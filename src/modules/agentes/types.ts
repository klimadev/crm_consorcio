import type { CategoriaEfeito } from "@/lib/dominio";
import type { ModoAgente, PresetAgente } from "@/lib/agentes/presets";
import type { Perfil } from "@/lib/tipos";
import type { ConfiguracaoMcp } from "@/lib/mcp/configuracao";

export type VisibilidadeAgente = "PESSOAL" | "EMPRESA";
export type EstadoAgente = "RASCUNHO" | "PUBLICADO" | "INATIVO";
export type SecaoAgentes = "chaves" | "catalogo" | "editor" | "teste" | "historico";

export type ToolAgente = { nome: string; versao: 1 };

export type StatusMcp = Pick<ConfiguracaoMcp, "enabled" | "mode">;

export type ModuloAgentesProps = { perfil: Perfil; statusMcp: StatusMcp };
export type Agente = {
  id: string;
  nome: string;
  descricao: string;
  instrucoes: string;
  modelo_recomendado: string;
  tools: ToolAgente[];
  autonomia: AutonomiaAgente;
  modo: ModoAgente;
  visibilidade: VisibilidadeAgente;
  estado: EstadoAgente;
  preset_id: string | null;
  versao_publicada: number | null;
  publicado_em: string | null;
  atualizado_em: string;
  pode_editar: boolean;
  compativel: boolean;
};

export type AgenteEntrada = Omit<
  Agente,
  "id" | "estado" | "versao_publicada" | "publicado_em" | "atualizado_em" | "pode_editar" | "compativel"
>;

export type ChaveApi = {
  id: string;
  nome: string;
  prefixo: string;
  estado: "ATIVA" | "REVOGADA";
  agente_padrao_id: string | null;
  tipo_titular: "FUNCIONARIO" | "CONTA_EMPRESA";
  expira_em: string | null;
  ultimo_uso_em: string | null;
  revogada_em: string | null;
  criado_em: string;
  atualizado_em: string;
};

export type ChaveApiEntrada = {
  nome: string;
  expira_em?: string | null;
  agente_padrao_id?: string | null;
};

export type ChaveApiCriada = { chave: ChaveApi; segredo: string };

export type EventoAuditoria = {
  id: string;
  id_agente: string | null;
  agente_nome?: string | null;
  tool: string;
  recurso: string | null;
  resultado: string;
  decisao: string;
  correlation_id: string;
  dry_run: boolean;
  criado_em: string;
};

export type Paginacao = { pagina: number; total_paginas: number; total: number };

export type FiltrosAuditoria = {
  agente_id: string;
  tool: string;
  resultado: string;
  de: string;
  ate: string;
  pagina: number;
};

export type ResultadoTeste = {
  tool: string;
  dry_run: boolean;
  resultado: string;
  decisao: string;
  detalhes?: unknown;
  correlation_id: string;
  codigo_erro?: string;
};

export type DraftAgente = AgenteEntrada & { id: string | null; estado: EstadoAgente };

export type ResultadoApi<T> =
  | { ok: true; dados: T }
  | { ok: false; erro: string; codigo?: string; correlationId?: string };

export type FiltrosCatalogo = {
  busca: string;
  categoria: "todas" | CategoriaEfeito;
  estado: "todos" | EstadoAgente | "NAO_INSTALADO";
  origem: "todos" | "presets" | "personalizados";
};

export type ItemCatalogo =
  | { tipo: "preset"; id: string; nome: string; descricao: string; tools: ToolAgente[]; estado: "NAO_INSTALADO"; publicado_em: null; preset: PresetAgente }
  | { tipo: "agente"; id: string; nome: string; descricao: string; tools: ToolAgente[]; estado: EstadoAgente; publicado_em: string | null; agente: Agente };
