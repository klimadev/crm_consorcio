import type {
  AbaCobranca,
  ClienteInadimplencia,
  ContadoresCobranca,
  ParcelaCobranca,
} from "@/lib/api/recebimentos";

export type OpcaoFiltro = { id: string; nome: string };
export type AgingCobranca = "1_30" | "31_60" | "61_mais" | null;
export type SituacaoCobranca = "em_dia" | "em_atraso" | null;

export type UseRecebimentos2Return = {
  carregando: boolean;
  erro: string | null;
  aba: AbaCobranca;
  setAba: (aba: AbaCobranca) => void;
  recarregar: () => void;
  contadores: ContadoresCobranca;
  busca: string;
  setBusca: (valor: string) => void;
  mesReferencia: string;
  setMesReferencia: (valor: string) => void;
  idPdv: string;
  setIdPdv: (valor: string) => void;
  idFuncionario: string;
  setIdFuncionario: (valor: string) => void;
  aging: AgingCobranca;
  setAging: (valor: AgingCobranca) => void;
  situacao: SituacaoCobranca;
  setSituacao: (valor: SituacaoCobranca) => void;
  /** Paga uma parcela (vencida ou a vencer) com a data dada (default hoje); recarrega a fila. */
  pagandoId: string | null;
  pagarParcela: (idParcela: string, dataPagamento?: string) => Promise<boolean>;
  numeroParcela: number | null;
  setNumeroParcela: (valor: number | null) => void;
  diaVencimento: 15 | 20 | null;
  setDiaVencimento: (valor: 15 | 20 | null) => void;
  dataInicial: string;
  setDataInicial: (valor: string) => void;
  dataFinal: string;
  setDataFinal: (valor: string) => void;
  opcoesPdvs: OpcaoFiltro[];
  opcoesResponsaveis: OpcaoFiltro[];
  temFiltrosAtivos: boolean;
  limparFiltros: () => void;
  itensAberto: ParcelaCobranca[];
  clientesInadimplencia: ClienteInadimplencia[];
  pagina: number;
  porPagina: number;
  totalItens: number;
  totalPaginas: number;
  setPagina: (pagina: number) => void;
  expandido: string | null;
  alternarPlano: (idLead: string) => Promise<void>;
  parcelasDoLead: Record<string, ParcelaCobranca[]>;
  planosCarregando: string[];
  copiarTelefone: (telefone: string) => void;
};
