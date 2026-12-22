import { resolverFaixaPeriodo } from "@/lib/mcp/periodo";
import type { Prisma } from "@prisma/client";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import type { CobrancaRecebimentos, FiltrosRecebimentos, RecebimentosResposta } from "@/lib/api/recebimentos";
import { prisma } from "@/lib/prisma";
import { esquemaListarRecebimentos } from "@/lib/validacoes";
import { inicioDoDia } from "@/lib/financeiro/parcelas";
import { montarCarteira } from "@/lib/financeiro/carteira";
import { gravarCacheRecebimentos, lerCacheRecebimentos } from "@/lib/financeiro/cache-recebimentos";
import { classificarCobranca } from "@/lib/financeiro/cobranca";
import { buscarParcelasCobranca } from "@/lib/financeiro/cobranca-servico";
import {
  consultarBucketsMensais,
  consultarCarteiraPorLead,
  consultarRecebidosPorFuncionario,
  consultarResumoAgregado,
  consultarTotalRecebidoAnterior,
  type FiltrosAgregacao,
} from "@/lib/financeiro/consultas-recebimentos";
import { metadadosPaginacao, paginacaoSolicitada } from "@/lib/mcp/paginacao";
import { correspondeBusca, normalizarTextoParaBusca } from "@/lib/busca";

const DIA_MS = 24 * 60 * 60 * 1000;

// Dias de leads que casam com a busca sem acento/caixa (nome, telefone,
// funcionário e PDV), escopados pela empresa. Usado no churn, onde o filtro
// não vai para o SQL agregado; `[]` significa "buscou e nada casou".
async function resolverIdsLeadsPorBusca(empresaId: string, busca: string): Promise<string[]> {
  const termoNormalizado = normalizarTextoParaBusca(busca);
  if (!termoNormalizado) return [];
  const leads = await prisma.lead.findMany({
    where: { id_empresa: empresaId },
    select: {
      id: true,
      nome: true,
      telefone: true,
      funcionario: { select: { nome: true, pdv: { select: { nome: true } } } },
    },
  });
  return leads
    .filter(
      (lead) =>
        correspondeBusca(lead.nome, termoNormalizado) ||
        correspondeBusca(lead.telefone, termoNormalizado) ||
        correspondeBusca(lead.funcionario?.nome, termoNormalizado) ||
        correspondeBusca(lead.funcionario?.pdv?.nome, termoNormalizado),
    )
    .map((lead) => lead.id);
}

function obterPeriodoComparativo(dataInicial?: string, dataFinal?: string) {
  if (!dataInicial || !dataFinal) return null;
  const inicio = inicioDoDia(dataInicial);
  const fim = inicioDoDia(dataFinal);
  const diffMs = Math.max(fim.getTime() - inicio.getTime(), DIA_MS);
  return {
    inicioAnterior: new Date(inicio.getTime() - diffMs),
    fimAnterior: new Date(fim.getTime() - diffMs),
  };
}

export async function obterRecebimentos(
  contexto: ContextoOperacao,
  entrada: FiltrosRecebimentos,
): Promise<ResultadoOperacao<RecebimentosResposta>> {
  if (contexto.perfil !== "EMPRESA" && contexto.perfil !== "ADMINISTRADOR_FINANCEIRO") return { ok: false, codigo: "SEM_PERMISSAO", erro: "Sem permissão." };
  const validacao = esquemaListarRecebimentos.safeParse(entrada);
  if (!validacao.success) return { ok: false, codigo: "VALIDACAO", erro: "Parâmetros de busca inválidos." };
  const faixaPeriodo = resolverFaixaPeriodo({
    periodo: validacao.data.periodo,
    data_inicial: validacao.data.data_inicial,
    data_final: validacao.data.data_final,
  });
  if (faixaPeriodo.erro) return { ok: false, codigo: "VALIDACAO", erro: faixaPeriodo.erro };
  // So o periodo HUMANIZADO vira ISO; datas explicitas passam intocadas (contrato legado).
  const periodoIso = validacao.data.periodo && faixaPeriodo.faixa
    ? {
        data_inicial: faixaPeriodo.faixa.inicio.toISOString().slice(0, 10),
        data_final: faixaPeriodo.faixa.fim.toISOString().slice(0, 10),
      }
    : {};
  const filtros = {
    ...validacao.data,
    ...periodoIso,
    por_pagina: validacao.data.limite ?? validacao.data.por_pagina,
  };
  const chaveCache = [
    `recebimentos:${contexto.id_empresa}`,
    filtros.busca ?? "",
    filtros.data_inicial ?? "",
    filtros.data_final ?? "",
    filtros.id_funcionario ?? "",
    filtros.id_pdv ?? "",
    String(filtros.numero_parcela ?? ""),
    ...(filtros.aba
      ? [
          filtros.aba,
          filtros.mes_referencia ?? "",
          filtros.aging ?? "",
          String(filtros.numero_parcela ?? ""),
          String(filtros.dia_vencimento ?? ""),
          String(filtros.pagina ?? 1),
          String(filtros.por_pagina ?? 50),
        ]
      : []),
  ].join("|");
  const emCache = lerCacheRecebimentos(chaveCache);
  if (emCache) return { ok: true, dados: emCache };

  const hoje = inicioDoDia();
  const dataInicial = filtros.data_inicial ? new Date(filtros.data_inicial) : null;
  const dataFinal = filtros.data_final ? new Date(filtros.data_final) : null;
  const filtrosAgregacao: FiltrosAgregacao = {
    idEmpresa: contexto.id_empresa,
    dataInicial,
    dataFinal,
    busca: filtros.busca?.trim() ?? "",
    idFuncionario: filtros.id_funcionario ?? null,
    idPdv: filtros.id_pdv ?? null,
    numeroParcela: filtros.numero_parcela ?? null,
  };
  const idsLeadsPorBusca = filtrosAgregacao.busca
    ? await resolverIdsLeadsPorBusca(contexto.id_empresa, filtrosAgregacao.busca)
    : null;
  const limiteVencimento7Dias = new Date(hoje.getTime() + 8 * DIA_MS);
  const periodoComparativo = obterPeriodoComparativo(filtros.data_inicial, filtros.data_final);
  const limitesPeriodo = {
    ...(dataInicial ? { gte: dataInicial } : {}),
    ...(dataFinal ? { lte: dataFinal } : {}),
  };
  const whereChurn: Prisma.ParcelaWhereInput = {
    id_empresa: contexto.id_empresa,
    status: "CANCELADA",
    ...(dataInicial || dataFinal
      ? { OR: [{ data_vencimento: { ...limitesPeriodo } }, { data_pagamento: { ...limitesPeriodo } }] }
      : {}),
    ...(filtros.id_funcionario || filtros.id_pdv
      ? {
          lead: {
            ...(filtros.id_funcionario ? { id_funcionario: filtros.id_funcionario } : {}),
            ...(filtros.id_pdv ? { funcionario: { id_pdv: filtros.id_pdv } } : {}),
          },
        }
      : {}),
    ...(idsLeadsPorBusca && idsLeadsPorBusca.length > 0
      ? { id_lead: { in: idsLeadsPorBusca } }
      : {}),
  };

  const [resumoAgg, buckets, carteiraAgregada, gruposPagasPlano, funcionariosOpcoes, totalRecebidoPeriodoAnterior, recebidosPorFuncionario] = await Promise.all([
    consultarResumoAgregado(prisma, filtrosAgregacao, { hoje, limiteVencendo7Dias: limiteVencimento7Dias }),
    consultarBucketsMensais(prisma, filtrosAgregacao),
    consultarCarteiraPorLead(prisma, filtrosAgregacao, { hoje }),
    prisma.parcela.groupBy({
      by: ["id_lead"],
      where: { id_empresa: contexto.id_empresa, status: "PAGA" },
      _count: { _all: true },
    }),
    prisma.funcionario.findMany({
      where: { id_empresa: contexto.id_empresa },
      select: { id: true, nome: true, pdv: { select: { id: true, nome: true } } },
      orderBy: { nome: "asc" },
    }),
    periodoComparativo
      ? consultarTotalRecebidoAnterior(prisma, filtrosAgregacao, {
          inicio: periodoComparativo.inicioAnterior,
          fim: periodoComparativo.fimAnterior,
        })
      : Promise.resolve(0),
    consultarRecebidosPorFuncionario(prisma, {
      idEmpresa: contexto.id_empresa,
      dataInicial,
      dataFinal,
      idFuncionario: filtros.id_funcionario ?? null,
      idPdv: filtros.id_pdv ?? null,
    }),
  ]);
  // Busca preenchida e nada casou -> churn vazio, sem `in: []` no Prisma.
  const gruposChurn =
    idsLeadsPorBusca && idsLeadsPorBusca.length === 0
      ? []
      : await prisma.parcela.groupBy({
          by: ["numero_parcela"],
          where: whereChurn,
          orderBy: { numero_parcela: "asc" },
          _count: { _all: true },
          _sum: { valor: true },
        });
  let cobranca: CobrancaRecebimentos | undefined;
  if (filtros.aba) {
    const parcelasCobranca = await buscarParcelasCobranca(prisma, contexto.id_empresa, filtros);
    cobranca = classificarCobranca(parcelasCobranca, {
      aba: filtros.aba,
      situacao: filtros.situacao,
      data_inicial: filtros.data_inicial,
      data_final: filtros.data_final,
      mes_referencia: filtros.mes_referencia,
      aging: filtros.aging,
      numero_parcela: filtros.numero_parcela,
      dia_vencimento: filtros.dia_vencimento,
      pagina: filtros.pagina ?? 1,
      por_pagina: filtros.por_pagina ?? 50,
    }, hoje);
  }


  const totalPrevisto = resumoAgg.totalRecebido + resumoAgg.totalAtrasado + resumoAgg.totalEmAberto;
  const denominadorRetencao = resumoAgg.totalRecebido + resumoAgg.totalPerdido;
  const variacaoRecebidoPeriodo = totalRecebidoPeriodoAnterior > 0
    ? ((resumoAgg.totalRecebidoPeriodo - totalRecebidoPeriodoAnterior) / totalRecebidoPeriodoAnterior) * 100
    : resumoAgg.totalRecebidoPeriodo > 0 ? 100 : 0;
  const idsLeads = new Set<string>();
  for (const grupo of [...carteiraAgregada.grupoAtraso, ...carteiraAgregada.grupoAguardando, ...carteiraAgregada.grupoPagasPeriodo]) {
    idsLeads.add(grupo.id_lead);
  }
  const leadsCarteira = idsLeads.size > 0
    ? await prisma.lead.findMany({
        where: { id: { in: [...idsLeads] }, id_empresa: contexto.id_empresa },
        select: { id: true, nome: true, telefone: true },
      })
    : [];
  const pagasGlobais = Object.fromEntries(gruposPagasPlano.map((grupo) => [grupo.id_lead, grupo._count._all]));
  const carteira = montarCarteira({ leads: leadsCarteira, ...carteiraAgregada, pagasGlobais });
  const opcoesPdvs = Array.from(new Map(funcionariosOpcoes.map((funcionario) => [
    funcionario.pdv.id,
    { id: funcionario.pdv.id, nome: funcionario.pdv.nome },
  ])).values());

  // total_por_funcionario: fonte estruturada de desempenho individual por
  // período para o Lab Chat e agentes. Recebidos (valor e quantidade) de cada
  // funcionário no mesmo recorte de pagamento do resumo — sem reconstruir um
  // histórico de movimentação de lead/parcela que não existe. A ordenação desc
  // por valor já vem da consulta; nomes são resolvidos em funcionariosOpcoes
  // já buscado (sem consulta extra). Sem recebimentos no recorte: array vazio.
  const nomesPorFuncionario = new Map(funcionariosOpcoes.map((funcionario) => [funcionario.id, funcionario.nome]));
  const total_por_funcionario = recebidosPorFuncionario.map((recebido) => ({
    id_funcionario: recebido.id_funcionario,
    nome: nomesPorFuncionario.get(recebido.id_funcionario) ?? null,
    recebidos_valor: recebido.recebidos_valor,
    recebidos_quantidade: recebido.recebidos_quantidade,
  }));

  const payload: RecebimentosResposta = {
    resumo: {
      totalRecebidoPeriodo: resumoAgg.totalRecebidoPeriodo,
      totalEmAberto: resumoAgg.totalEmAberto,
      totalAtrasado: resumoAgg.totalAtrasado,
      taxaAdimplencia: totalPrevisto > 0 ? (resumoAgg.totalRecebido / totalPrevisto) * 100 : 0,
      quantidadeRecebidas: resumoAgg.quantidadeRecebidas,
      quantidadePendentes: resumoAgg.quantidadePendentes,
      quantidadeAtrasadas: resumoAgg.quantidadeAtrasadas,
      quantidadeMonitoradas: resumoAgg.quantidadeMonitoradas,
      parcelasVencendo7Dias: resumoAgg.parcelasVencendo7Dias,
      variacaoRecebidoPeriodo,
      totalPerdidoChurn: resumoAgg.totalPerdido,
      quantidadePerdidas: resumoAgg.quantidadePerdidas,
      taxaRetencaoParcelas: denominadorRetencao > 0 ? resumoAgg.totalRecebido / denominadorRetencao : 1,
      churnPorParcela: gruposChurn.map((grupo) => ({
        numero_parcela: grupo.numero_parcela,
        quantidade: grupo._count._all,
        valor: grupo._sum.valor ?? 0,
      })),
      quantidadeAbortadas: resumoAgg.quantidadeAbortadas,
      totalAbortado: resumoAgg.totalAbortado,
    },
    graficos: {
      recebimentosPorPeriodo: buckets.map((bucket) => ({ label: bucket.label, recebido: bucket.recebido, previsto: bucket.previsto })),
      distribuicaoStatus: [
        { status: "PAGA", quantidade: resumoAgg.quantidadeRecebidas, valor: resumoAgg.totalRecebido },
        { status: "AGUARDANDO", quantidade: resumoAgg.quantidadePendentes, valor: resumoAgg.totalEmAberto },
        { status: "ATRASADA", quantidade: resumoAgg.quantidadeAtrasadas, valor: resumoAgg.totalAtrasado },
        { status: "CANCELADA", quantidade: resumoAgg.quantidadeCanceladas, valor: resumoAgg.totalCancelado },
        { status: "ABORTADA", quantidade: resumoAgg.quantidadeAbortadas, valor: resumoAgg.totalAbortado },
      ],
    },
    carteira,
    total: carteira.length,
    filtrosAplicados: filtros,
    opcoes: {
      pdvs: opcoesPdvs,
      responsaveis: funcionariosOpcoes.map((funcionario) => ({ id: funcionario.id, nome: funcionario.nome })),
    },
    total_por_funcionario,
    ...(cobranca ? { cobranca } : {}),
  };
  gravarCacheRecebimentos(chaveCache, payload);
  return { ok: true, dados: payload };
}

export async function resumirRecebimentos(contexto: ContextoOperacao, entrada: FiltrosRecebimentos) {
  const resultado = await obterRecebimentos(contexto, entrada);
  if (!resultado.ok) return resultado;
  const { resumo, graficos, filtrosAplicados, total_por_funcionario } = resultado.dados;
  return {
    ok: true as const,
    dados: { resumo, graficos, filtrosAplicados, total_por_funcionario },
  };
}

export async function consultarCarteiraRecebimentos(contexto: ContextoOperacao, entrada: FiltrosRecebimentos) {
  const resultado = await obterRecebimentos(contexto, entrada);
  if (!resultado.ok) return resultado;
  const { carteira, filtrosAplicados, opcoes, total } = resultado.dados;
  // entrada bruta: o schema injeta defaults de pagina/por_pagina, então só
  // conta como pedido paginado quem realmente enviou pagina/limite/por_pagina.
  const pagina = paginacaoSolicitada(entrada as Record<string, unknown>);
  if (!pagina) return { ok: true as const, dados: { carteira, filtrosAplicados, opcoes, total } };
  const inicio = (pagina.pagina - 1) * pagina.limite;
  return {
    ok: true as const,
    dados: {
      carteira: carteira.slice(inicio, inicio + pagina.limite),
      filtrosAplicados,
      opcoes,
      total,
      ...metadadosPaginacao(pagina, total),
    },
  };
}
