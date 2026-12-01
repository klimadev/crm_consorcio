import type { Perfil } from "@/lib/tipos";

export type OrigemOperacao = "WEB" | "MCP";
export type TipoTitular = "CONTA_EMPRESA" | "FUNCIONARIO";
export type CategoriaEfeito =
  | "read"
  | "write"
  | "sensitive"
  | "destructive"
  | "financial_write";

export type TitularOperacao = {
  id: string;
  tipo: TipoTitular;
};

export type ContextoOperacao = {
  id_usuario: string;
  id_titular: string;
  tipo_titular: TipoTitular;
  id_empresa: string;
  perfil: Perfil;
  id_pdv: string | null;
  id_chave_api: string | null;
  id_agente: string | null;
  origem: OrigemOperacao;
  correlation_id: string;
  permitir_outbound_whatsapp: boolean;
  /** Executa a mutação real de domínio, mas reverte o banco e suprime efeitos. */
  dry_run?: boolean;
};

export type CodigoErroOperacao =
  | "NAO_ENCONTRADO"
  | "SEM_PERMISSAO"
  | "VALIDACAO"
  | "CONFLITO"
  | "APROVACAO_NECESSARIA"
  | "ERRO_INTERNO";

export type ResultadoOperacao<T> =
  | { ok: true; dados: T }
  | {
      ok: false;
      erro: string;
      codigo: CodigoErroOperacao;
      detalhes?: Record<string, unknown>;
    };

export interface CasoDeUso<Entrada, Saida> {
  executar(
    contexto: ContextoOperacao,
    entrada: Entrada,
  ): Promise<ResultadoOperacao<Saida>>;
}
