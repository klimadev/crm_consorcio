import { randomUUID } from "node:crypto";
import type {
  ContextoOperacao,
  TitularOperacao,
} from "@/lib/dominio";
import type { SessaoToken } from "@/lib/tipos";

export function contextoWebDaSessao(
  sessao: SessaoToken,
  titular: TitularOperacao,
  correlationId = randomUUID(),
): ContextoOperacao {
  return {
    ...sessao,
    id_titular: titular.id,
    tipo_titular: titular.tipo,
    id_chave_api: null,
    id_agente: null,
    origem: "WEB",
    correlation_id: correlationId,
    permitir_outbound_whatsapp: true,
  };
}

export function contextoMcp({
  sessao,
  titular,
  idChaveApi,
  idAgente = null,
  correlationId = randomUUID(),
}: {
  sessao: SessaoToken;
  titular: TitularOperacao;
  idChaveApi: string;
  idAgente?: string | null;
  correlationId?: string;
}): ContextoOperacao {
  return {
    ...sessao,
    id_titular: titular.id,
    tipo_titular: titular.tipo,
    id_chave_api: idChaveApi,
    id_agente: idAgente,
    origem: "MCP",
    correlation_id: correlationId,
    permitir_outbound_whatsapp: false,
  };
}

export function sessaoDoContexto(contexto: ContextoOperacao): SessaoToken {
  return {
    id_usuario: contexto.id_usuario,
    id_empresa: contexto.id_empresa,
    perfil: contexto.perfil,
    id_pdv: contexto.id_pdv,
  };
}
