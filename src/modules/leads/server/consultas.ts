import { prisma } from "@/lib/prisma";
import { whereLeadsPorPerfil } from "@/lib/permissoes";
import { analisarLeads } from "@/lib/analise-inteligente/engine";
import { sessaoDoContexto } from "@/lib/contexto-operacao";
import type { CasoDeUso } from "@/lib/dominio";
import { comErroInterno, esquemaIdLead, falha, sucesso, validarEntrada } from "./compartilhado";

export const listarLeads: CasoDeUso<unknown, unknown> = {
  executar: (contexto) => comErroInterno("Erro ao listar leads.", async () => {
    const sessao = sessaoDoContexto(contexto);
    const whereLeads = await whereLeadsPorPerfil(sessao);

    const [estagios, leads, funcionarios, pdvs] = await Promise.all([
      prisma.estagioFunil.findMany({
        where: { id_empresa: sessao.id_empresa },
        orderBy: { ordem: "asc" },
      }),
      prisma.lead.findMany({
        where: whereLeads,
        orderBy: { atualizado_em: "desc" },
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

    const leadsComPdv = await Promise.all(leads.map(async (lead) => {
      let gestores: Array<{ nome: string }> = [];
      if (lead.funcionario.id_pdv) {
        gestores = await prisma.funcionario.findMany({
          where: { id_pdv: lead.funcionario.id_pdv, cargo: "GERENTE", ativo: true },
          select: { nome: true },
          orderBy: { nome: "asc" },
        });
      }
      return {
        ...lead,
        id_pdv: lead.funcionario.id_pdv,
        pdv: lead.funcionario.pdv,
        gestores,
        quantidade_parcelas: lead._count.parcelas,
        transferencia_pendente: lead.transferencias[0] ?? null,
      };
    }));

    const analise = await analisarLeads(sessao.id_empresa).catch(() => null);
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
    const ultimoLead = await prisma.lead.findFirst({
      where: {
        id_empresa: sessao.id_empresa,
        ...(sessao.perfil === "COLABORADOR"
          ? { id_funcionario: sessao.id_usuario }
          : sessao.perfil === "GERENTE" && sessao.id_pdv
            ? { funcionario: { id_pdv: sessao.id_pdv } }
            : sessao.perfil === "GERENTE"
              ? { id_funcionario: { in: [] } }
              : {}),
      },
      orderBy: { atualizado_em: "desc" },
      select: { atualizado_em: true },
    });
    return sucesso({ versao: ultimoLead?.atualizado_em ?? null });
  }),
};

export const listarEstagios: CasoDeUso<unknown, unknown> = {
  executar: (contexto) => comErroInterno("Erro ao listar estagios.", async () => {
    const estagios = await prisma.estagioFunil.findMany({
      where: { id_empresa: contexto.id_empresa },
      orderBy: { ordem: "asc" },
    });
    return sucesso({ estagios });
  }),
};
