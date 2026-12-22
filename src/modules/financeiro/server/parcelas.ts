import { registrarHistoricoMovimentacao } from "@/lib/historico-movimentacao";
import { z } from "zod";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import { sessaoDoContexto } from "@/lib/contexto-operacao";
import { whereLeadsPorPerfil } from "@/lib/permissoes";
import { prisma } from "@/lib/prisma";
import {
  esquemaAtualizarParcela,
  esquemaCancelarParcela,
  esquemaGerarParcelas,
  esquemaPagarParcela,
  esquemaReabrirParcela,
  mensagemErroValidacao,
} from "@/lib/validacoes";
import { inicioDoDia } from "@/lib/financeiro/parcelas";
import { invalidarCacheRecebimentos } from "@/lib/financeiro/cache-recebimentos";
import { metadadosPaginacao } from "@/lib/mcp/paginacao";

export const esquemaListarParcelas = z.object({
  id_lead: z.string().min(1, "Lead invalido.").optional().describe("Filtra parcelas de um lead."),
  status: z.string().trim().max(40).optional().describe("Filtra por status financeiro."),
  tab: z.enum(["proximos", "atrasados", "recebidos", "canceladas"]).optional().describe("Aba de parcelas."),
  limit: z.coerce.number().int().min(1).max(300).optional().describe("Máximo de parcelas retornadas, até 300."),
  pagina: z.coerce.number().int().min(1).optional().describe("Página solicitada (a partir de 1); com pagina, limit vira tamanho da página."),
  limite: z.coerce.number().int().min(1).max(300).optional().describe("Tamanho da página (alias de limit quando pagina é informada)."),
}).strict();
export const esquemaExcluirPlano = z.object({
  id_lead: z.string().min(1, "Lead invalido.").describe("UUID do lead dono do plano."),
  forcar: z.boolean().optional().describe("Exclui o plano mesmo com parcelas pagas."),
}).strict();

export type EntradaListarParcelas = z.infer<typeof esquemaListarParcelas>;
export type EntradaGerarPlano = z.infer<typeof esquemaGerarParcelas>;
export type EntradaAtualizarParcela = z.infer<typeof esquemaAtualizarParcela> & { id: string };
export type EntradaPagarParcela = z.infer<typeof esquemaPagarParcela> & { id: string };
export type EntradaCancelarParcela = z.infer<typeof esquemaCancelarParcela> & { id: string };

function falha(codigo: "NAO_ENCONTRADO" | "SEM_PERMISSAO" | "VALIDACAO" | "CONFLITO", erro: string): { ok: false; codigo: typeof codigo; erro: string } {
  return { ok: false, codigo, erro };
}

function validar<T>(schema: z.ZodType<T>, entrada: unknown): { ok: true; dados: T } | { ok: false; codigo: "VALIDACAO"; erro: string } {
  const validacao = schema.safeParse(entrada);
  return validacao.success
    ? { ok: true, dados: validacao.data }
    : falha("VALIDACAO", mensagemErroValidacao(validacao.error));
}

function semPermissao(contexto: ContextoOperacao) {
  return contexto.perfil === "COLABORADOR";
}

function gerarDatasVencimento(dataInicial: Date, quantidade: number): Date[] {
  const datas: Date[] = [];
  const diaOriginal = dataInicial.getDate();

  for (let i = 0; i < quantidade; i += 1) {
    const data = new Date(dataInicial);
    data.setDate(1);
    data.setMonth(data.getMonth() + i);
    const ultimoDiaDoMes = new Date(data.getFullYear(), data.getMonth() + 1, 0).getDate();
    data.setDate(Math.min(diaOriginal, ultimoDiaDoMes));
    datas.push(data);
  }
  return datas;
}

export async function listarParcelas(
  contexto: ContextoOperacao,
  entrada: EntradaListarParcelas,
): Promise<ResultadoOperacao<{
  parcelas: unknown[];
  total: number;
  tem_mais: boolean;
  pagina?: number;
  limite?: number;
  total_paginas?: number;
}>> {
  const validacao = validar(esquemaListarParcelas, entrada);
  if (!validacao.ok) return validacao;
  const { id_lead: idLead, status, tab, limit, pagina, limite } = validacao.dados;
  const paginado = pagina !== undefined || limite !== undefined;
  const take = paginado
    ? Math.min(Math.max(Number(limite ?? limit ?? 50), 1), 300)
    : Math.min(Math.max(Number(limit ?? 50), 1), 300);
  const paginaAtual = Math.max(1, Math.floor(Number(pagina ?? 1)) || 1);
  const skip = paginado ? (paginaAtual - 1) * take : 0;

  if (tab && contexto.perfil !== "EMPRESA") return falha("SEM_PERMISSAO", "Sem permissão.");

  // FINANCEIRO lê parcelas da empresa inteira (ficha da carteira); as mutações
  // estruturais seguem bloqueadas nas rotas/guards. Demais perfis: escopo normal.
  const whereLeadPermitido =
    contexto.perfil === "ADMINISTRADOR_FINANCEIRO"
      ? { id_empresa: contexto.id_empresa }
      : await whereLeadsPorPerfil(sessaoDoContexto(contexto));
  if (idLead) {
    const leadPermitido = await prisma.lead.findFirst({
      where: { id: idLead, ...whereLeadPermitido },
      select: { id: true },
    });
    if (!leadPermitido) return falha("NAO_ENCONTRADO", "Lead não encontrado.");
  }

  const hoje = inicioDoDia();
  const whereBase = {
    id_empresa: contexto.id_empresa,
    ...(idLead ? { id_lead: idLead } : { lead: whereLeadPermitido }),
  };
  const whereFiltro = tab === "proximos"
    ? { ...whereBase, status: { in: ["AGUARDANDO", "ATRASADA"] }, data_pagamento: null, data_vencimento: { gte: hoje } }
    : tab === "atrasados"
      ? { ...whereBase, status: { in: ["AGUARDANDO", "ATRASADA"] }, data_pagamento: null, data_vencimento: { lt: hoje } }
      : tab === "recebidos"
        ? { ...whereBase, status: "PAGA" }
        : tab === "canceladas"
          ? { ...whereBase, status: { in: ["CANCELADA", "ABORTADA"] } }
          : status ? { ...whereBase, status } : whereBase;

  const [parcelasMaisUm, total] = await Promise.all([
    prisma.parcela.findMany({
      where: whereFiltro,
      include: { lead: { select: { id: true, nome: true, telefone: true, valor_consorcio: true } } },
      orderBy: tab === "recebidos"
        ? [{ data_pagamento: "desc" }, { data_vencimento: "desc" }]
        : [{ data_vencimento: "asc" }],
      skip,
      take: take + 1,
    }),
    prisma.parcela.count({ where: whereFiltro }),
  ]);

  const tem_mais = parcelasMaisUm.length > take;
  const parcelas = parcelasMaisUm.slice(0, take);

  return {
    ok: true,
    dados: {
      parcelas: parcelas.map((parcela) => {
        if (parcela.status === "PAGA" || parcela.data_pagamento || parcela.status === "CANCELADA" || parcela.status === "ABORTADA") return parcela;
        return { ...parcela, status: inicioDoDia(parcela.data_vencimento) < hoje ? "ATRASADA" : "AGUARDANDO" };
      }),
      total,
      tem_mais,
      ...(paginado ? metadadosPaginacao({ pagina: paginaAtual, limite: take }, total) : {}),
    },
  };
}

export async function gerarPlanoParcelas(
  contexto: ContextoOperacao,
  entrada: EntradaGerarPlano,
): Promise<ResultadoOperacao<{ ok: true; parcelas_criadas: number }>> {
  if (semPermissao(contexto)) return falha("SEM_PERMISSAO", "Sem permissão.");
  const validacao = validar(esquemaGerarParcelas, entrada);
  if (!validacao.ok) return validacao;
  const dados = validacao.dados;

  const lead = await prisma.lead.findFirst({
    where: { id: dados.id_lead, ...(await whereLeadsPorPerfil(sessaoDoContexto(contexto))) },
    select: { id: true },
  });
  if (!lead) return falha("NAO_ENCONTRADO", "Lead não encontrado.");

  const [parcelasExistentes, parcelasPendentes, maiorNumeroParcela] = await Promise.all([
    prisma.parcela.count({ where: { id_empresa: contexto.id_empresa, id_lead: dados.id_lead } }),
    prisma.parcela.count({
      where: {
        id_empresa: contexto.id_empresa,
        id_lead: dados.id_lead,
        data_pagamento: null,
        status: { notIn: ["PAGA", "CANCELADA", "ABORTADA"] },
      },
    }),
    prisma.parcela.aggregate({
      where: { id_empresa: contexto.id_empresa, id_lead: dados.id_lead },
      _max: { numero_parcela: true },
    }),
  ]);

  if (parcelasPendentes > 0) {
    return falha("CONFLITO", "Este lead já possui parcelas pendentes cadastradas. Edite ou remova as pendentes antes de gerar um novo plano.");
  }

  const quantidadeTotalPlano = parcelasExistentes + dados.quantidade_parcelas;
  const proximoNumeroParcela = (maiorNumeroParcela._max.numero_parcela ?? 0) + 1;

  const datas = gerarDatasVencimento(new Date(dados.data_primeiro_vencimento), dados.quantidade_parcelas);
  const parcelasParaCriar = datas.map((dataVencimento, indice) => ({
    id_empresa: contexto.id_empresa,
    id_lead: dados.id_lead,
    numero_parcela: proximoNumeroParcela + indice,
    quantidade_total: quantidadeTotalPlano,
    valor: dados.valor_parcela,
    data_vencimento: dataVencimento,
    status: "AGUARDANDO" as const,
  }));

  await prisma.$transaction(async (tx) => {
    if (parcelasExistentes > 0) {
      await tx.parcela.updateMany({
        where: { id_empresa: contexto.id_empresa, id_lead: dados.id_lead },
        data: { quantidade_total: quantidadeTotalPlano },
      });
    }
    await tx.parcela.createMany({ data: parcelasParaCriar });
  });
  invalidarCacheRecebimentos(contexto.id_empresa, contexto.dry_run);
  return { ok: true, dados: { ok: true, parcelas_criadas: parcelasParaCriar.length } };
}

export async function atualizarPlanoParcelas(
  contexto: ContextoOperacao,
  entrada: EntradaGerarPlano,
): Promise<ResultadoOperacao<{ ok: true; parcelas_criadas: number }>> {
  if (semPermissao(contexto)) return falha("SEM_PERMISSAO", "Sem permissão.");
  const validacao = validar(esquemaGerarParcelas, entrada);
  if (!validacao.ok) return validacao;
  const dados = validacao.dados;

  const lead = await prisma.lead.findFirst({
    where: { id: dados.id_lead, ...(await whereLeadsPorPerfil(sessaoDoContexto(contexto))) },
    select: { id: true },
  });
  if (!lead) return falha("NAO_ENCONTRADO", "Lead não encontrado.");

  const filtroPendentes = {
    id_empresa: contexto.id_empresa,
    id_lead: dados.id_lead,
    data_pagamento: null,
    status: { notIn: ["PAGA", "CANCELADA", "ABORTADA"] },
  } as const;
  const [parcelasExistentes, parcelasPendentes, maiorNumeroParcela] = await Promise.all([
    prisma.parcela.count({ where: { id_empresa: contexto.id_empresa, id_lead: dados.id_lead } }),
    prisma.parcela.count({ where: filtroPendentes }),
    prisma.parcela.aggregate({
      where: { id_empresa: contexto.id_empresa, id_lead: dados.id_lead },
      _max: { numero_parcela: true },
    }),
  ]);

  const quantidadeTotalPlano = parcelasExistentes - parcelasPendentes + dados.quantidade_parcelas;
  const proximoNumeroParcela = (maiorNumeroParcela._max.numero_parcela ?? 0) + 1;

  const datas = gerarDatasVencimento(new Date(dados.data_primeiro_vencimento), dados.quantidade_parcelas);
  const parcelasParaCriar = datas.map((dataVencimento, indice) => ({
    id_empresa: contexto.id_empresa,
    id_lead: dados.id_lead,
    numero_parcela: proximoNumeroParcela + indice,
    quantidade_total: quantidadeTotalPlano,
    valor: dados.valor_parcela,
    data_vencimento: dataVencimento,
    status: "AGUARDANDO" as const,
  }));

  await prisma.$transaction(async (tx) => {
    if (parcelasPendentes > 0) {
      await tx.parcela.deleteMany({ where: filtroPendentes });
    }
    await tx.parcela.updateMany({
      where: { id_empresa: contexto.id_empresa, id_lead: dados.id_lead },
      data: { quantidade_total: quantidadeTotalPlano },
    });
    await tx.parcela.createMany({ data: parcelasParaCriar });
  });
  invalidarCacheRecebimentos(contexto.id_empresa, contexto.dry_run);
  return { ok: true, dados: { ok: true, parcelas_criadas: parcelasParaCriar.length } };
}

export async function excluirPlanoParcelas(
  contexto: ContextoOperacao,
  entrada: z.infer<typeof esquemaExcluirPlano>,
): Promise<ResultadoOperacao<{ ok: true; excluidas: number; preservadas_pagas: number }>> {
  if (semPermissao(contexto)) return falha("SEM_PERMISSAO", "Sem permissão.");
  const validacao = validar(esquemaExcluirPlano, entrada);
  if (!validacao.ok) return validacao;
  const { id_lead: idLead, forcar = false } = validacao.dados;

  const lead = await prisma.lead.findFirst({
    where: { id: idLead, ...(await whereLeadsPorPerfil(sessaoDoContexto(contexto))) },
    select: { id: true },
  });
  if (!lead) return falha("NAO_ENCONTRADO", "Lead não encontrado.");

  if (forcar) {
    const resultado = await prisma.parcela.deleteMany({ where: { id_empresa: contexto.id_empresa, id_lead: idLead } });
    invalidarCacheRecebimentos(contexto.id_empresa, contexto.dry_run);
    return { ok: true, dados: { ok: true, excluidas: resultado.count, preservadas_pagas: 0 } };
  }

  const parcelasPagas = await prisma.parcela.count({
    where: { id_empresa: contexto.id_empresa, id_lead: idLead, OR: [{ status: "PAGA" }, { data_pagamento: { not: null } }] },
  });
  const resultado = await prisma.parcela.deleteMany({
    where: parcelasPagas > 0
      ? { id_empresa: contexto.id_empresa, id_lead: idLead, status: { not: "PAGA" }, data_pagamento: null }
      : { id_empresa: contexto.id_empresa, id_lead: idLead },
  });
  invalidarCacheRecebimentos(contexto.id_empresa, contexto.dry_run);
  return { ok: true, dados: { ok: true, excluidas: resultado.count, preservadas_pagas: parcelasPagas } };
}

async function buscarParcelaPermitida(contexto: ContextoOperacao, id: string, escopoNaConsulta = false) {
  // ADMINISTRADOR_FINANCEIRO: whereLeadsPorPerfil é escopo vazio (sem leads),
  // mas nas operações pontuais de parcela paga/desfaz/nota/atualiza com escopo
  // de empresa. POST/DELETE/cancelar/reabrir já são 403 nas rotas — não afrouxar.
  const wherePermitido =
    contexto.perfil === "ADMINISTRADOR_FINANCEIRO"
      ? { id_empresa: contexto.id_empresa }
      : await whereLeadsPorPerfil(sessaoDoContexto(contexto));
  const parcela = await prisma.parcela.findFirst({
    where: { id, id_empresa: contexto.id_empresa, ...(escopoNaConsulta ? { lead: wherePermitido } : {}) },
    include: { lead: { select: { id: true } } },
  });
  if (!parcela || escopoNaConsulta) return parcela;
  const leadPermitido = await prisma.lead.findFirst({
    where: { id: parcela.id_lead, ...wherePermitido },
    select: { id: true },
  });
  return leadPermitido ? parcela : null;
}

export async function atualizarParcela(
  contexto: ContextoOperacao,
  entrada: EntradaAtualizarParcela,
): Promise<ResultadoOperacao<{ parcela: unknown }>> {
  if (semPermissao(contexto)) return falha("SEM_PERMISSAO", "Sem permissão.");
  const validacao = validar(esquemaAtualizarParcela.extend(z.object({ id: z.string().trim().min(1) }).shape), entrada);
  if (!validacao.ok) return validacao;
  const { id, ...dados } = validacao.dados;
  const parcela = await buscarParcelaPermitida(contexto, id);
  if (!parcela) return falha("NAO_ENCONTRADO", "Parcela não encontrada.");
  if (parcela.status === "CANCELADA" || parcela.status === "ABORTADA") {
    return falha("VALIDACAO", "Parcela cancelada ou encerrada não pode ser editada. Reabra a parcela primeiro.");
  }

  const proximaDataPagamento = dados.data_pagamento === undefined
    ? parcela.data_pagamento
    : dados.data_pagamento === null ? null : new Date(dados.data_pagamento);
  const proximoStatus = dados.status ?? (dados.data_pagamento !== undefined ? (proximaDataPagamento ? "PAGA" : "AGUARDANDO") : parcela.status);
  const atualizada = await prisma.parcela.update({
    where: { id: parcela.id },
    data: {
      valor: dados.valor ?? parcela.valor,
      data_vencimento: dados.data_vencimento ? new Date(dados.data_vencimento) : parcela.data_vencimento,
      status: proximoStatus === "PAGA" ? "PAGA" : proximoStatus === "ATRASADA" ? "ATRASADA" : "AGUARDANDO",
      data_pagamento: proximoStatus === "PAGA" ? proximaDataPagamento : null,
      ...(dados.observacao_cobranca !== undefined ? { observacao_cobranca: dados.observacao_cobranca } : {}),
    },
  });
  if (proximoStatus !== parcela.status) {
    await registrarHistoricoMovimentacao(prisma, {
      idEmpresa: contexto.id_empresa, idParcela: parcela.id, idLead: parcela.id_lead,
      tipo: "PARCELA_ATUALIZAR", de: parcela.status, para: proximoStatus,
      idUsuario: contexto.id_usuario, origem: contexto.origem ?? "WEB",
    });
  }
  invalidarCacheRecebimentos(contexto.id_empresa, contexto.dry_run);
  return { ok: true, dados: { parcela: atualizada } };
}

export async function pagarParcela(
  contexto: ContextoOperacao,
  entrada: EntradaPagarParcela,
): Promise<ResultadoOperacao<{ parcela: unknown }>> {
  if (semPermissao(contexto)) return falha("SEM_PERMISSAO", "Sem permissão.");
  const validacao = validar(esquemaPagarParcela.extend({ id: z.string().trim().min(1) }), entrada);
  if (!validacao.ok) return validacao;
  const parcela = await buscarParcelaPermitida(contexto, validacao.dados.id);
  if (!parcela) return falha("NAO_ENCONTRADO", "Parcela não encontrada.");
  if (parcela.status === "PAGA" || parcela.data_pagamento) return falha("VALIDACAO", "Parcela já está paga.");
  if (parcela.status === "CANCELADA" || parcela.status === "ABORTADA") return falha("VALIDACAO", "Parcela cancelada ou encerrada não pode ser paga.");

  const atualizada = await prisma.parcela.update({
    where: { id: parcela.id },
    data: { status: "PAGA", data_pagamento: new Date(validacao.dados.data_pagamento) },
  });
  await registrarHistoricoMovimentacao(prisma, {
    idEmpresa: contexto.id_empresa, idParcela: parcela.id, idLead: parcela.id_lead,
    tipo: "PARCELA_PAGAR", de: parcela.status, para: "PAGA",
    idUsuario: contexto.id_usuario, origem: contexto.origem ?? "WEB",
  });
  invalidarCacheRecebimentos(contexto.id_empresa, contexto.dry_run);
  return { ok: true, dados: { parcela: atualizada } };
}

export async function cancelarParcela(
  contexto: ContextoOperacao,
  entrada: EntradaCancelarParcela,
): Promise<ResultadoOperacao<{ ok: true; canceladas: 1; abortadas: number }>> {
  if (semPermissao(contexto)) return falha("SEM_PERMISSAO", "Sem permissão.");
  // FINANCEIRO só paga/desfaz/nota/atualiza; cancelar é estrutural (403 na web,
  // e aqui para o MCP que não tem gate por perfil).
  if (contexto.perfil === "ADMINISTRADOR_FINANCEIRO") return falha("SEM_PERMISSAO", "Sem permissão.");
  const validacao = validar(esquemaCancelarParcela.extend({ id: z.string().trim().min(1) }).strict(), entrada);
  if (!validacao.ok) return validacao;
  const { id, ...dados } = validacao.dados;
  const parcela = await buscarParcelaPermitida(contexto, id, true);
  if (!parcela) return falha("NAO_ENCONTRADO", "Parcela não encontrada.");
  if (parcela.status === "PAGA" || parcela.data_pagamento) return falha("VALIDACAO", "Parcela paga não pode ser cancelada.");
  if (parcela.status === "CANCELADA") return falha("VALIDACAO", "Parcela já está cancelada.");

  const dadosCancelamento = {
    motivo_cancelamento: dados.motivo ?? null,
    cancelado_em: dados.data_cancelamento ? new Date(dados.data_cancelamento) : new Date(),
    cancelado_por: contexto.id_usuario,
  };
  if (dados.modo === "PONTUAL") {
    await prisma.parcela.update({ where: { id: parcela.id }, data: { status: "CANCELADA", ...dadosCancelamento } });
    await registrarHistoricoMovimentacao(prisma, {
      idEmpresa: contexto.id_empresa, idParcela: parcela.id, idLead: parcela.id_lead,
      tipo: "PARCELA_CANCELAR", de: parcela.status, para: "CANCELADA",
      idUsuario: contexto.id_usuario, origem: contexto.origem ?? "WEB", detalhe: dadosCancelamento.motivo_cancelamento,
    });
    invalidarCacheRecebimentos(contexto.id_empresa, contexto.dry_run);
    return { ok: true, dados: { ok: true, canceladas: 1, abortadas: 0 } };
  }

  const abortadas = await prisma.$transaction(async (tx) => {
    await tx.parcela.update({ where: { id: parcela.id }, data: { status: "CANCELADA", ...dadosCancelamento } });

    const resultado = await tx.parcela.updateMany({
      where: {
        id_empresa: contexto.id_empresa,
        id_lead: parcela.id_lead,
        numero_parcela: { gt: parcela.numero_parcela },
        status: { notIn: ["PAGA", "CANCELADA"] },
      },
      data: { status: "ABORTADA", ...dadosCancelamento },
    });
    return resultado.count;
  });
  await registrarHistoricoMovimentacao(prisma, {
    idEmpresa: contexto.id_empresa, idParcela: parcela.id, idLead: parcela.id_lead,
    tipo: "PARCELA_CANCELAR", de: parcela.status, para: "CANCELADA",
    idUsuario: contexto.id_usuario, origem: contexto.origem ?? "WEB", detalhe: dadosCancelamento.motivo_cancelamento,
  });
  invalidarCacheRecebimentos(contexto.id_empresa, contexto.dry_run);
  return { ok: true, dados: { ok: true, canceladas: 1, abortadas } };
}

export async function reabrirParcela(
  contexto: ContextoOperacao,
  entrada: { id: string },
): Promise<ResultadoOperacao<{ ok: true; parcela: unknown }>> {
  if (semPermissao(contexto)) return falha("SEM_PERMISSAO", "Sem permissão.");
  if (contexto.perfil === "ADMINISTRADOR_FINANCEIRO") return falha("SEM_PERMISSAO", "Sem permissão.");
  const validacao = validar(esquemaReabrirParcela.extend({ id: z.string().trim().min(1) }), entrada);
  if (!validacao.ok) return validacao;
  const parcela = await buscarParcelaPermitida(contexto, validacao.dados.id, true);
  if (!parcela) return falha("NAO_ENCONTRADO", "Parcela não encontrada.");
  if (parcela.status !== "CANCELADA" && parcela.status !== "ABORTADA") {
    return falha("VALIDACAO", "Apenas parcelas canceladas ou encerradas podem ser reabertas.");
  }
  const reaberta = await prisma.parcela.update({
    where: { id: parcela.id },
    data: { status: "AGUARDANDO", motivo_cancelamento: null, cancelado_em: null, cancelado_por: null },
  });
  await registrarHistoricoMovimentacao(prisma, {
    idEmpresa: contexto.id_empresa, idParcela: parcela.id, idLead: parcela.id_lead,
    tipo: "PARCELA_REABRIR", de: parcela.status, para: "AGUARDANDO",
    idUsuario: contexto.id_usuario, origem: contexto.origem ?? "WEB",
  });
  invalidarCacheRecebimentos(contexto.id_empresa, contexto.dry_run);
  return { ok: true, dados: { ok: true, parcela: reaberta } };
}

export async function excluirParcela(
  contexto: ContextoOperacao,
  entrada: { id: string },
): Promise<ResultadoOperacao<{ excluida: true; parcela: unknown }>> {
  if (semPermissao(contexto)) return falha("SEM_PERMISSAO", "Sem permissão.");
  if (contexto.perfil === "ADMINISTRADOR_FINANCEIRO") return falha("SEM_PERMISSAO", "Sem permissão.");
  const validacao = validar(z.object({ id: z.string().trim().min(1) }).strict(), entrada);
  if (!validacao.ok) return validacao;
  const parcela = await buscarParcelaPermitida(contexto, validacao.dados.id);
  if (!parcela) return falha("NAO_ENCONTRADO", "Parcela não encontrada.");
  if (parcela.status === "PAGA" || parcela.data_pagamento) return falha("VALIDACAO", "Não é possível excluir uma parcela já paga.");
  await prisma.parcela.delete({ where: { id: parcela.id } });
  invalidarCacheRecebimentos(contexto.id_empresa, contexto.dry_run);
  return { ok: true, dados: { excluida: true, parcela } };
}
