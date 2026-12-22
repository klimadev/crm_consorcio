type ApiErro = {
  erro?: string;
};

type ResultadoApi<T> =
  | { ok: true; dados: T }
  | { ok: false; erro: string };

// Unidade de trabalho da carteira: um cliente, uma linha, uma verdade.
// Estado derivado das parcelas dele dentro do filtro atual.
export type ClienteCarteira = {
  id_lead: string;
  nome: string;
  telefone: string;
  estado: "em_atraso" | "em_dia" | "pago_no_periodo";
  valorEmRisco: number;
  quantidadeAtrasadas: number;
  quantidadePendentes: number;
  valorPendente: number;
  proximoVencimento: string | null;
  primeiroAtraso: string | null;
  ultimoPagamento: string | null;
  pagasPlano: number;
  totalPlano: number;
};

export type ChurnPorParcela = {
  numero_parcela: number;
  quantidade: number;
  valor: number;
};

export type DistribuicaoStatusItem = {
  status: "AGUARDANDO" | "ATRASADA" | "PAGA" | "CANCELADA" | "ABORTADA";
  quantidade: number;
  valor: number;
};

export type RecebimentosResumo = {
  totalRecebidoPeriodo: number;
  totalEmAberto: number;
  totalAtrasado: number;
  taxaAdimplencia: number;
  quantidadeRecebidas: number;
  quantidadePendentes: number;
  quantidadeAtrasadas: number;
  quantidadeMonitoradas: number;
  parcelasVencendo7Dias: number;
  variacaoRecebidoPeriodo: number;
  totalPerdidoChurn: number;
  quantidadePerdidas: number;
  taxaRetencaoParcelas: number;
  churnPorParcela: ChurnPorParcela[];
  quantidadeAbortadas: number;
  totalAbortado: number;
};

export type RecebimentosResposta = {
  resumo: RecebimentosResumo;
  graficos: {
    recebimentosPorPeriodo: Array<{ label: string; recebido: number; previsto: number }>;
    distribuicaoStatus: DistribuicaoStatusItem[];
  };
  carteira: ClienteCarteira[];
  filtrosAplicados: {
    busca?: string;
    data_inicial?: string;
    data_final?: string;
    id_pdv?: string;
    id_funcionario?: string;
  };
  opcoes: {
    pdvs: Array<{ id: string; nome: string }>;
    responsaveis: Array<{ id: string; nome: string }>;
  };
  /**
   * Recebidos no período agrupados pelo funcionário responsável pelo lead.
   * Fonte estruturada de desempenho individual por período para o Lab Chat e
   * agentes: mesmo recorte do resumo existente (status PAGA,
   * data_pagamento dentro de data_inicial/data_final, escopo empresa/PDV/
   * funcionário já aplicados) — sem reconstruir um histórico de movimentação
   * que não existe. Ordenado desc por recebidos_valor; funcionários sem
   * recebimentos no recorte não aparecem. Nome resolve em opcoes.responsaveis
   * (null quando o id não está no mapa).
   */
  total_por_funcionario: Array<{
    id_funcionario: string;
    nome: string | null;
    recebidos_valor: number;
    recebidos_quantidade: number;
  }>;
  cobranca?: CobrancaRecebimentos;
  /** Total de itens da carteira já com os filtros aplicados; disponível sem consulta extra. */
  total: number;
};

export type FiltrosRecebimentos = {
  busca?: string;
  data_inicial?: string;
  data_final?: string;
  id_pdv?: string;
  id_funcionario?: string;
  aba?: AbaCobranca;
  /** Situação global do cliente no plano: em atraso (alguma vencida P2-P12 aberta) ou em dia (nenhuma). Combinável com aba/numero_parcela. */
  situacao?: "em_dia" | "em_atraso";
  mes_referencia?: string;
  aging?: "1_30" | "31_60" | "61_mais";
  numero_parcela?: number;
  dia_vencimento?: 15 | 20;
  pagina?: number;
  por_pagina?: number;
};

export type AbaCobranca = "a_vencer" | "em_atraso" | "inadimplencia";

export type IndicadorCobranca = "a_vencer" | "em_atraso" | "duas_em_aberto";

export type ContadoresCobranca = {
  a_vencer: number;
  em_atraso: number;
  inadimplencia: number;
};

export type PaginaCobranca = {
  pagina: number;
  por_pagina: number;
  total: number;
  total_paginas: number;
};

export type ParcelaCobranca = {
  id_parcela: string;
  id_lead: string;
  nome: string;
  telefone: string;
  numero_parcela: number;
  quantidade_total: number;
  mes_referencia: string;
  data_vencimento: string; // ISO
  data_pagamento: string | null; // ISO
  status: "AGUARDANDO" | "ATRASADA" | "PAGA" | "CANCELADA" | "ABORTADA";
  dias: number;
  indicador: IndicadorCobranca;
};

export type ClienteInadimplencia = {
  id_lead: string;
  nome: string;
  telefone: string;
  quantidade_pendentes: number;
  primeiro_vencimento: string; // ISO
  indicador: "em_atraso" | "duas_em_aberto";
  parcelas: ParcelaCobranca[];
};

type CobrancaBase<TItens> = {
  itens: TItens[];
  contadores: ContadoresCobranca;
  paginacao: PaginaCobranca;
};

export type CobrancaRecebimentos =
  | ({ aba: "a_vencer" } & CobrancaBase<ParcelaCobranca>)
  | ({ aba: "em_atraso" } & CobrancaBase<ParcelaCobranca>)
  | ({ aba: "inadimplencia" } & CobrancaBase<ClienteInadimplencia>);

async function lerJsonSeguro<T>(resposta: Response): Promise<T> {
  return (await resposta.json().catch(() => ({}))) as T;
}

export async function listarRecebimentos(filtros: FiltrosRecebimentos): Promise<ResultadoApi<RecebimentosResposta>> {
  const searchParams = new URLSearchParams();

  for (const [chave, valor] of Object.entries(filtros)) {
    if (valor === undefined || valor === null || valor === "") continue;
    searchParams.set(chave, String(valor));
  }

  const resposta = await fetch(`/api/recebimentos?${searchParams.toString()}`);
  const json = await lerJsonSeguro<RecebimentosResposta & ApiErro>(resposta);

  if (!resposta.ok) {
    return { ok: false, erro: json.erro ?? "Erro ao buscar painel de recebimentos." };
  }

  return { ok: true, dados: json };
}
