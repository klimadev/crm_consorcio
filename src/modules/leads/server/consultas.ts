import { prisma } from "@/lib/prisma";
import { whereLeadsPorPerfil } from "@/lib/permissoes";
import { correspondeBusca, normalizarTextoParaBusca } from "@/lib/busca";
import { analisarLeads } from "@/lib/analise-inteligente/engine";
import { sessaoDoContexto } from "@/lib/contexto-operacao";
import type { CasoDeUso } from "@/lib/dominio";
import { comErroInterno, esquemaIdLead, falha, sucesso, validarEntrada } from "./compartilhado";
import { metadadosPaginacao, paginacaoSolicitada, parametrosPaginacao } from "@/lib/mcp/paginacao";
import { resolverFaixaPeriodo } from "@/lib/mcp/periodo";

const LIMITE_PADRAO = 50;
const LIMITE_MAXIMO = 200;

type ArgumentosListarLeads = {
  limite?: unknown;
  pagina?: unknown;
  dias_parados_minimo?: unknown;
  todos?: unknown;
  busca?: unknown;
  id_funcionario?: unknown;
  id_pdv?: unknown;
  id_estagio?: unknown;
  tipo_estagio?: unknown;
  data_inicial?: unknown;
  data_final?: unknown;
  periodo?: unknown;
};

// "Parado" segue a regra de calcularPendenciasLead: atualizado_em antiga e
// estágio não GANHO/PERDIDO. Sem data de entrada no estágio no schema, o
// critério é dias desde a última atualização do lead.
function ondeLeadsParados(whereLeads: object, diasParadosMinimo: unknown) {
  const dias = Number(diasParadosMinimo ?? NaN);
  if (!Number.isFinite(dias) || dias < 0) return whereLeads;
  const limite = new Date();
  limite.setDate(limite.getDate() - Math.floor(dias));
  return {
    ...whereLeads,
    atualizado_em: { lte: limite },
    estagio: { tipo: { notIn: ["GANHO", "PERDIDO"] } },
  };
}

export const listarLeads: CasoDeUso<unknown, unknown> = {
  executar: (contexto, entrada) => comErroInterno("Erro ao listar leads.", async () => {
    const sessao = sessaoDoContexto(contexto);
    const whereLeads = await whereLeadsPorPerfil(sessao);

    const args = entrada && typeof entrada === "object" ? (entrada as ArgumentosListarLeads) : {};
    // todos=1: snapshot completo numa única query (board precisa do conjunto
    // inteiro para filtros/badges consistentes; paginar no cliente criaria
    // race/duplicação entre páginas). Sem todos, vale a paginação padrão.
    const todos = args.todos === true || args.todos === "1" || args.todos === "true";
    const limite = todos ? Number.MAX_SAFE_INTEGER : Math.min(Math.max(Number(args.limite ?? LIMITE_PADRAO), 1), LIMITE_MAXIMO);
    const pagina = todos ? 1 : Math.max(Number(args.pagina ?? 1), 1);
    const skip = (pagina - 1) * limite;
    let where = ondeLeadsParados(whereLeads, args.dias_parados_minimo) as Record<string, unknown>;
    // Filtros de leitura do agente/web: só estreitam o escopo do titular (whereLeadsPorPerfil).
    const filtros: Record<string, unknown> = {};
    if (typeof args.busca === "string" && args.busca.trim()) {
      const termoNormalizado = normalizarTextoParaBusca(args.busca);
      // Casamento sem acento nos dois lados: 'joao' casa 'João' armazenado.
      // Query minima escopada: apenas ids e campos de busca dentro do escopo do titular.
      const candidatos = await prisma.lead.findMany({
        where: whereLeads,
        select: { id: true, nome: true, telefone: true },
      });
      const idsBusca = candidatos
        .filter(
          (lead) =>
            correspondeBusca(lead.nome, termoNormalizado) ||
            correspondeBusca(lead.telefone, termoNormalizado),
        )
        .map((lead) => lead.id);
      filtros.id = { in: idsBusca };
    }
    if (typeof args.id_funcionario === "string" && args.id_funcionario) filtros.id_funcionario = args.id_funcionario;
    if (typeof args.id_estagio === "string" && args.id_estagio) filtros.id_estagio = args.id_estagio;
    if (typeof args.id_pdv === "string" && args.id_pdv) filtros.funcionario = { id_pdv: args.id_pdv };
    if (args.tipo_estagio === "ABERTO" || args.tipo_estagio === "GANHO" || args.tipo_estagio === "PERDIDO") {
      filtros.estagio = { tipo: args.tipo_estagio };
    }
    const criado: Record<string, Date> = {};
    const faixaPeriodo = resolverFaixaPeriodo({
      periodo: typeof args.periodo === "string" ? args.periodo : undefined,
      data_inicial: typeof args.data_inicial === "string" ? args.data_inicial : undefined,
      data_final: typeof args.data_final === "string" ? args.data_final : undefined,
    });
    if (faixaPeriodo.erro) {
      return sucesso({ erro: faixaPeriodo.erro, codigo: "VALIDACAO" } as never);
    }
    if (faixaPeriodo.faixa) {
      criado.gte = faixaPeriodo.faixa.inicio;
      // datas explicitas sem um dos lados: respeita so o informado
      if (typeof args.data_final === "string" || faixaPeriodo.faixa.rotulo !== "datas explicitas") {
        criado.lte = faixaPeriodo.faixa.fim;
      }
      if (typeof args.data_inicial !== "string" && faixaPeriodo.faixa.rotulo === "datas explicitas") {
        delete criado.gte;
      }
    }
    if (Object.keys(criado).length > 0) filtros.criado_em = criado;
    if (Object.keys(filtros).length > 0 && !("AND" in where)) {
      where = { ...where, ...filtros };
    } else if (Object.keys(filtros).length > 0) {
      where = { AND: [where, filtros] as never };
    }

    const [estagios, total, leads, funcionarios, pdvs] = await Promise.all([
      prisma.estagioFunil.findMany({
        where: { id_empresa: sessao.id_empresa },
        orderBy: { ordem: "asc" },
      }),
      prisma.lead.count({ where }),
      prisma.lead.findMany({
        where,
        orderBy: { atualizado_em: "desc" },
        ...(todos ? {} : { take: limite, skip }),
        include: {
          funcionario: {
            select: {
              id_pdv: true,
              pdv: { select: { id: true, nome: true } },
            },
          },
          _count: { select: { parcelas: true } },
          transferencias: {
            where: { status: "PENDENTE" },
            select: {
              id: true,
              status: true,
              criado_em: true,
              funcionario_origem: { select: { id: true, nome: true } },
              funcionario_destino: { select: { id: true, nome: true } },
            },
            take: 1,
          },
        },
      }),
      prisma.funcionario.findMany({
        where: (sessao.perfil === "GERENTE" || sessao.perfil === "COLABORADOR") && sessao.id_pdv
          ? { id_empresa: sessao.id_empresa, ativo: true, id_pdv: sessao.id_pdv }
          : { id_empresa: sessao.id_empresa, ativo: true },
        select: {
          id: true,
          nome: true,
          cargo: true,
          id_pdv: true,
          pdv: { select: { id: true, nome: true } },
        },
        orderBy: { nome: "asc" },
      }),
      sessao.perfil === "EMPRESA"
        ? prisma.pdv.findMany({
            where: { id_empresa: sessao.id_empresa },
            select: { id: true, nome: true },
            orderBy: { nome: "asc" },
          })
        : Promise.resolve([]),
    ]);

    // Gestores em lote: uma query por snapshot, não uma por lead (N+1).
    const idsPdv = [...new Set(leads.map((lead) => lead.funcionario.id_pdv).filter(Boolean))] as string[];
    const gestoresPorPdv = new Map<string, Array<{ nome: string }>>();
    if (idsPdv.length > 0) {
      const gestores = await prisma.funcionario.findMany({
        where: { id_pdv: { in: idsPdv }, cargo: "GERENTE", ativo: true },
        select: { nome: true, id_pdv: true },
        orderBy: { nome: "asc" },
      });
      for (const gestor of gestores) {
        const lista = gestoresPorPdv.get(gestor.id_pdv ?? "") ?? [];
        lista.push({ nome: gestor.nome });
        gestoresPorPdv.set(gestor.id_pdv ?? "", lista);
      }
    }

    const leadsComPdv = leads.map((lead) => ({
      ...lead,
      dias_parado: Math.max(
        0,
        Math.floor((Date.now() - new Date(lead.atualizado_em).getTime()) / 86_400_000),
      ),
      id_pdv: lead.funcionario.id_pdv,
      pdv: lead.funcionario.pdv,
      gestores: lead.funcionario.id_pdv ? (gestoresPorPdv.get(lead.funcionario.id_pdv) ?? []) : [],
      quantidade_parcelas: lead._count.parcelas,
      transferencia_pendente: lead.transferencias[0] ?? null,
    }));

    const analise = await analisarLeads(sessao.id_empresa, {
      idsLeads: leadsComPdv.map((lead) => lead.id),
    }).catch(() => null);
    const alertaPorLead = new Map<string, (typeof analise)["alerts"][number]>();
    if (analise?.premium) {
      for (const alerta of analise.alerts) {
        if (!alertaPorLead.has(alerta.leadId)) alertaPorLead.set(alerta.leadId, alerta);
      }
    }

    return sucesso({
      estagios,
      leads: leadsComPdv.map((lead) => ({
        ...lead,
        alerta_premium: alertaPorLead.get(lead.id) ?? null,
      })),
      total,
      pagina,
      limite,
      total_paginas: limite >= Number.MAX_SAFE_INTEGER ? 1 : Math.max(1, Math.ceil(total / limite)),
      tem_mais: skip + leads.length < total,
      funcionarios,
      pdvs,
    });
  }),
};

export const obterLead: CasoDeUso<unknown, unknown> = {
  executar: (contexto, entrada) => comErroInterno("Erro ao obter lead.", async () => {
    const validacao = validarEntrada(esquemaIdLead, entrada);
    if (!validacao.ok) return validacao;
    const sessao = sessaoDoContexto(contexto);
    const whereLeads = await whereLeadsPorPerfil(sessao);
    const lead = await prisma.lead.findFirst({
      where: { id: validacao.dados.id, ...whereLeads },
      select: {
        id: true,
        nome: true,
        telefone: true,
        origem: true,
        anuncio_titulo: true,
        anuncio_descricao: true,
        observacoes: true,
        valor_consorcio: true,
        criado_em: true,
        atualizado_em: true,
        aprovado_em: true,
        aprovado_por: true,
        gestor_id: true,
        consultor_id: true,
        estagio: { select: { id: true, nome: true } },
        funcionario: {
          select: {
            id: true,
            nome: true,
            id_pdv: true,
            pdv: { select: { id: true, nome: true } },
          },
        },
        parcelas: {
          select: { id: true, numero_parcela: true, valor: true, data_vencimento: true, status: true },
          orderBy: { numero_parcela: "asc" },
        },
      },
    });
    if (!lead) return falha("NAO_ENCONTRADO", "Lead nao encontrado.");

    let gestores: Array<{ nome: string }> = [];
    if (lead.funcionario.id_pdv) {
      gestores = await prisma.funcionario.findMany({
        where: { id_pdv: lead.funcionario.id_pdv, cargo: "GERENTE", ativo: true },
        select: { nome: true },
        orderBy: { nome: "asc" },
      });
    }

    return sucesso({
      ...lead,
      id_pdv: lead.funcionario.id_pdv,
      pdv: lead.funcionario.pdv,
      gestores,
    });
  }),
};

export const sincronizarLeads: CasoDeUso<unknown, unknown> = {
  executar: (contexto) => comErroInterno("Erro ao sincronizar leads.", async () => {
    const sessao = sessaoDoContexto(contexto);
    const whereLead = {
      id_empresa: sessao.id_empresa,
      ...(sessao.perfil === "COLABORADOR"
        ? { id_funcionario: sessao.id_usuario }
        : sessao.perfil === "GERENTE" && sessao.id_pdv
          ? { funcionario: { id_pdv: sessao.id_pdv } }
          : sessao.perfil === "GERENTE"
            ? { id_funcionario: { in: [] } }
            : {}),
    };
    const [ultimoLead, total] = await Promise.all([
      prisma.lead.findFirst({
        where: whereLead,
        orderBy: { atualizado_em: "desc" },
        select: { atualizado_em: true },
      }),
      prisma.lead.count({ where: whereLead }),
    ]);
    return sucesso({ versao: ultimoLead?.atualizado_em ?? null, total });
  }),
};

export const listarEstagios: CasoDeUso<unknown, unknown> = {
  executar: (contexto, entrada) => comErroInterno("Erro ao listar estagios.", async () => {
    const where = { id_empresa: contexto.id_empresa };
    const pagina = paginacaoSolicitada(entrada);
    if (!pagina) {
      const estagios = await prisma.estagioFunil.findMany({ where, orderBy: { ordem: "asc" } });
      return sucesso({ estagios });
    }
    const [total, estagios] = await Promise.all([
      prisma.estagioFunil.count({ where }),
      prisma.estagioFunil.findMany({ where, orderBy: { ordem: "asc" }, ...parametrosPaginacao(pagina) }),
    ]);
    return sucesso({ estagios, ...metadadosPaginacao(pagina, total) });
  }),
};
