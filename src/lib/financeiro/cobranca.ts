import type {
  AbaCobranca,
  ClienteInadimplencia,
  CobrancaRecebimentos,
  ContadoresCobranca,
  IndicadorCobranca,
  PaginaCobranca,
  ParcelaCobranca,
} from "@/lib/api/recebimentos";

// ============================================================================
// Relógio e data: derivar tudo em America/Sao_Paulo, nunca confiar no
// ATRASADA persistido nem em deslocamento UTC de YYYY-MM-DD.
// ============================================================================

/**
 * Início do dia (00:00:00) no fuso America/Sao_Paulo.
 * Extrai os componentes de data no fuso alvo e reconstrói à meia-noite local,
 * para comparar apenas calendário (YYYY-MM-DD) sem deslocamento UTC.
 */
export function inicioDoDiaSaoPaulo(data: Date | string = new Date()): Date {
  const dia = new Date(data);
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(dia);
  const pegar = (tipo: string) => partes.find((p) => p.type === tipo)!.value;
  return new Date(`${pegar("year")}-${pegar("month")}-${pegar("day")}T00:00:00`);
}

/**
 * Competência de vencimento em YYYY-MM, derivada da data de vencimento.
 */
export function mesReferenciaDe(dataVencimento: Date | string): string {
  const dia = new Date(dataVencimento);
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(dia);
  const pegar = (tipo: string) => partes.find((p) => p.type === tipo)!.value;
  return `${pegar("year")}-${pegar("month")}`;
}

/**
 * Diferença em dias calendário entre duas datas (mesmo fuso), arredondada.
 */
export function diferencaDias(ini: Date, fim: Date): number {
  const diffMs = fim.getTime() - ini.getTime();
  return Math.round(diffMs / (24 * 60 * 60 * 1000));
}

// ============================================================================
// Elegibilidade da parcela (P2–P12, aberta).
// ============================================================================

const STATUS_NAO_ABERTA = ["PAGA", "CANCELADA", "ABORTADA"];

/**
 * Aberta = data_pagamento nula e status fora de PAGA/CANCELADA/ABORTADA.
 * Não confia no status ATRASADA persistido: a data é a verdade.
 */
export function ehParcelaAberta(parcela: Pick<ParcelaEntrada, "status" | "data_pagamento">): boolean {
  if (parcela.data_pagamento) return false;
  return !STATUS_NAO_ABERTA.includes(parcela.status);
}

/**
 * A parcela está dentro do limite P2–P12? O P1 fica fora de todos os contadores.
 */
export function ehLimiteP12(numeroParcela: number): boolean {
  return numeroParcela >= 2 && numeroParcela <= 12;
}

// ============================================================================
// Classificação de uma parcela em uma das visões de cobrança.
// ============================================================================

export type ParcelaEntrada = {
  id_parcela: string;
  id_lead: string;
  nome: string;
  telefone: string;
  numero_parcela: number;
  quantidade_total: number;
  data_vencimento: Date | string;
  data_pagamento: Date | string | null;
  status: string;
};

type ParcelaClassificada = ParcelaEntrada & {
  mes_referencia: string;
  dias: number;
  indicador: IndicadorCobranca;
  visao: "a_vencer" | "em_atraso";
};

/**
 * Classifica uma única parcela aberta em "a_vencer" ou "em_atraso".
 * Retorna null se não for elegível (paga, cancelada, abortada, fora de P2–P12).
 */
export function classificarParcela(
  parcela: ParcelaEntrada,
  hoje: Date,
): ParcelaClassificada | null {
  if (!ehParcelaAberta(parcela)) return null;
  if (!ehLimiteP12(parcela.numero_parcela)) return null;

  const vencimento = inicioDoDiaSaoPaulo(parcela.data_vencimento);
  const hojeDia = inicioDoDiaSaoPaulo(hoje);
  const dias = diferencaDias(hojeDia, vencimento);

  const visao = dias >= 0 ? "a_vencer" : "em_atraso";
  const indicador = visao as IndicadorCobranca;

  return {
    ...parcela,
    mes_referencia: mesReferenciaDe(parcela.data_vencimento),
    data_pagamento: null,
    status: visao === "em_atraso" ? "ATRASADA" : "AGUARDANDO",
    dias: visao === "a_vencer" ? dias : -dias,
    indicador,
    visao,
  };
}

// ============================================================================
// Filtro de envelhecimento (aging), apenas para em_atraso.
// ============================================================================

export function encaixaAging(diasAtraso: number, aging: "1_30" | "31_60" | "61_mais"): boolean {
  if (aging === "1_30") return diasAtraso >= 1 && diasAtraso <= 30;
  if (aging === "31_60") return diasAtraso >= 31 && diasAtraso <= 60;
  return diasAtraso >= 61; // 61_mais
}

// ============================================================================
// Montagem da resposta de cobrança.
// ============================================================================

type FiltrosClassificacao = {
  aba?: AbaCobranca;
  situacao?: "em_dia" | "em_atraso";
  data_inicial?: string;
  data_final?: string;
  mes_referencia?: string;
  aging?: "1_30" | "31_60" | "61_mais";
  numero_parcela?: number;
  dia_vencimento?: 15 | 20;
  pagina?: number;
  por_pagina?: number;
};

type GrupoInadimplencia = {
  id_lead: string;
  nome: string;
  telefone: string;
  parcelas: ParcelaCobranca[];
  primeiro_vencimento: Date;
};

function paginaPara<T>(itens: T[], pagina: number, por_pagina: number): PaginaCobranca {
  const total = itens.length;
  const total_paginas = Math.ceil(total / por_pagina) || 1;
  const inicio = (pagina - 1) * por_pagina;
  return { pagina, por_pagina, total, total_paginas, itens: itens.slice(inicio, inicio + por_pagina) } as unknown as PaginaCobranca;
}

/**
 * Classifica parcelas brutas nas três visões de cobrança, com contadores,
 * paginação e envelhecimento. Função pura: sem I/O, sem relógio (recebe `hoje`).
 */
export function classificarCobranca(
  parcelas: ParcelaEntrada[],
  filtros: FiltrosClassificacao,
  hoje: Date,
): CobrancaRecebimentos {
  const pagina = filtros.pagina ?? 1;
  const por_pagina = filtros.por_pagina ?? 50;


  // 1. Classificar cada parcela elegível do conjunto global do plano
  //    (sem recorte de data: a data restringe apenas as visões, nunca a dívida do cliente).
  const classificadas = parcelas
    .map((p) => classificarParcela(p, hoje))
    .filter((p): p is ParcelaClassificada => p !== null);

  // 2. Contagem global de vencidas (em_atraso) por cliente. Usada para o
  //    indicador agregado em qualquer aba e para a qualificação de inadimplência.
  const vencidasPorLead = new Map<string, number>();
  for (const p of classificadas) {
    if (p.visao === "em_atraso") {
      vencidasPorLead.set(p.id_lead, (vencidasPorLead.get(p.id_lead) ?? 0) + 1);
    }
  }
  const indicadorDeLead = (idLead: string, visao: ParcelaClassificada["visao"]): IndicadorCobranca =>
    (vencidasPorLead.get(idLead) ?? 0) >= 2 ? "duas_em_aberto" : visao;

  // 3. Período e competência recortam as visões, nunca o saldo global do cliente.
  const inicioPeriodo = filtros.data_inicial
    ? inicioDoDiaSaoPaulo(new Date(filtros.data_inicial)).getTime()
    : null;
  const fimPeriodo = filtros.data_final
    ? inicioDoDiaSaoPaulo(new Date(filtros.data_final)).getTime()
    : null;
  const porPeriodo = classificadas.filter((p) => {
    const vencimento = inicioDoDiaSaoPaulo(p.data_vencimento).getTime();
    return (inicioPeriodo === null || vencimento >= inicioPeriodo)
      && (fimPeriodo === null || vencimento <= fimPeriodo);
  });
  const porCompetencia = porPeriodo
    .filter((p) => filtros.mes_referencia === undefined || p.mes_referencia === filtros.mes_referencia)
    .filter((p) => filtros.numero_parcela === undefined || p.numero_parcela === filtros.numero_parcela)
    .filter((p) => filtros.dia_vencimento === undefined || inicioDoDiaSaoPaulo(p.data_vencimento).getDate() === filtros.dia_vencimento);

  // Situação global do cliente (plano inteiro P2-P12, sem recorte): em_dia =
  // nenhuma vencida aberta; em_atraso = ao menos uma. Combinável com a aba:
  // ex. situacao=em_dia + aba=a_vencer + numero_parcela=3 lista só a P3 de
  // quem está em dia. Não afeta os contadores (calculados sobre as visões
  // completas abaixo) nem a aba inadimplência, que já é só de atrasados.
  const porSituacao = (p: ParcelaClassificada): boolean => {
    if (filtros.situacao === undefined) return true;
    const atrasado = (vencidasPorLead.get(p.id_lead) ?? 0) > 0;
    return filtros.situacao === "em_atraso" ? atrasado : !atrasado;
  };

  const aVencer = porCompetencia
    .filter((p) => p.visao === "a_vencer" && porSituacao(p))
    .map((p) => ({ ...p, indicador: indicadorDeLead(p.id_lead, p.visao) }))
    .sort((a, b) => a.dias - b.dias); // vencimento mais próximo primeiro

  const emAtrasoBase = porCompetencia.filter((p) => p.visao === "em_atraso" && porSituacao(p));
  const emAtrasoFiltrado = filtros.aging === undefined
    ? emAtrasoBase
    : emAtrasoBase.filter((p) => encaixaAging(p.dias, filtros.aging));

  // Contadores das abas ignoram a situação (mesma regra de ignorar aba/aging):
  // contam as visões completas recortadas só por período/competência/parcela.
  const totalAtrasoContador = porCompetencia.filter((p) => p.visao === "em_atraso").length;
  const totalAVencerContador = porCompetencia.filter((p) => p.visao === "a_vencer").length;
  const emAtraso = emAtrasoFiltrado
    .map((p) => ({ ...p, indicador: indicadorDeLead(p.id_lead, p.visao) }))
    .sort((a, b) => b.dias - a.dias); // vencimento mais antigo / maior aging primeiro

  // 4. A competência atual/anterior qualifica o cliente; o detalhe revela todas
  //    as vencidas P2–P12 dele, inclusive as anteriores ao recorte.
  const hojeDia = inicioDoDiaSaoPaulo(hoje);
  const competenciasQualificacao = filtros.mes_referencia
    ? [filtros.mes_referencia]
    : [
        mesReferenciaDe(hojeDia),
        mesReferenciaDe(new Date(hojeDia.getFullYear(), hojeDia.getMonth() - 1, 1)),
      ];
  const leadsQualificados = new Set(
    porCompetencia
      .filter((p) => p.visao === "em_atraso" && competenciasQualificacao.includes(p.mes_referencia))
      .map((p) => p.id_lead),
  );
  const parcelasDetalhe = classificadas.filter(
    (p) => p.visao === "em_atraso" && leadsQualificados.has(p.id_lead),
  );
  const porLead = new Map<string, GrupoInadimplencia>();
  for (const p of parcelasDetalhe) {
    let grupo = porLead.get(p.id_lead);
    if (!grupo) {
      grupo = {
        id_lead: p.id_lead,
        nome: p.nome,
        telefone: p.telefone,
        parcelas: [],
        primeiro_vencimento: p.data_vencimento instanceof Date ? p.data_vencimento : new Date(p.data_vencimento),
      };
      porLead.set(p.id_lead, grupo);
    }
    grupo.parcelas.push({
      id_parcela: p.id_parcela,
      id_lead: p.id_lead,
      nome: p.nome,
      telefone: p.telefone,
      numero_parcela: p.numero_parcela,
      quantidade_total: p.quantidade_total,
      mes_referencia: p.mes_referencia,
      data_vencimento: p.data_vencimento instanceof Date ? p.data_vencimento.toISOString() : p.data_vencimento,
      data_pagamento: p.data_pagamento instanceof Date ? p.data_pagamento.toISOString() : p.data_pagamento,
      status: p.status as unknown as "AGUARDANDO" | "ATRASADA" | "PAGA" | "CANCELADA" | "ABORTADA",
      dias: p.dias,
      indicador: indicadorDeLead(p.id_lead, p.visao),
    });
    const vencimento = p.data_vencimento instanceof Date ? p.data_vencimento : new Date(p.data_vencimento);
    if (vencimento < grupo.primeiro_vencimento) {
      grupo.primeiro_vencimento = vencimento;
    }
  }

  const clientes: ClienteInadimplencia[] = [];
  for (const grupo of porLead.values()) {
    const indicador: "em_atraso" | "duas_em_aberto" = grupo.parcelas.length >= 2 ? "duas_em_aberto" : "em_atraso";
    clientes.push({
      id_lead: grupo.id_lead,
      nome: grupo.nome,
      telefone: grupo.telefone,
      quantidade_pendentes: grupo.parcelas.length,
      primeiro_vencimento: grupo.primeiro_vencimento.toISOString(),
      indicador,
      parcelas: grupo.parcelas.sort((a, b) => a.numero_parcela - b.numero_parcela),
    });
  }

  // 5. Ordenar inadimplência: duas_em_aberto primeiro, depois primeiro_vencimento, nome
  clientes.sort((a, b) => {
    if (a.indicador === "duas_em_aberto" && b.indicador !== "duas_em_aberto") return -1;
    if (a.indicador !== "duas_em_aberto" && b.indicador === "duas_em_aberto") return 1;
    const cmpData = a.primeiro_vencimento.localeCompare(b.primeiro_vencimento);
    if (cmpData !== 0) return cmpData;
    return a.nome.localeCompare(b.nome);
  });

  // 6. Contadores: a_vencer/em_atraso contam parcelas (visão recortada);
  //    inadimplencia conta clientes qualificados globalmente.
  //    Ignoram aba, aging e paginação; consideram busca, data, PDV, funcionario, mes_referencia.
  const contadores: ContadoresCobranca = {
    a_vencer: totalAVencerContador,
    em_atraso: totalAtrasoContador,
    inadimplencia: clientes.length,
  };

  // 7. Paginação apenas nos itens da aba solicitada
  const montarPagina = <T>(itens: T[]): { itens: T[]; paginacao: PaginaCobranca } => {
    const pag = paginaPara(itens, pagina, por_pagina);
    return { itens: pag.itens, paginacao: { pagina: pag.pagina, por_pagina: pag.por_pagina, total: pag.total, total_paginas: pag.total_paginas } };
  };

  const resultadoBase: Omit<CobrancaRecebimentos, "aba"> & { aba: AbaCobranca } = {
    contadores,
    paginacao: { pagina, por_pagina, total: 0, total_paginas: 0 },
  };

  switch (filtros.aba) {
    case "a_vencer": {
      const { itens, paginacao } = montarPagina(aVencer);
      return { ...resultadoBase, aba: "a_vencer", itens, paginacao };
    }
    case "em_atraso": {
      const { itens, paginacao } = montarPagina(emAtraso);
      return { ...resultadoBase, aba: "em_atraso", itens, paginacao };
    }
    case "inadimplencia": {
      const { itens, paginacao } = montarPagina(clientes);
      return { ...resultadoBase, aba: "inadimplencia", itens, paginacao };
    }
    default: {
      // Sem aba: retornar a_vencer como default (comportamento preservado para consumidores sem aba)
      const { itens, paginacao } = montarPagina(aVencer);
      return { ...resultadoBase, aba: "a_vencer", itens, paginacao };
    }
  }
}
