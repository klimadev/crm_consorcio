import type { AgenteMcp } from "@/lib/mcp/adapter";
import type { ContextoOperacao } from "@/lib/dominio";
import {
  autonomiaDoAgente,
  buscarAgenteVisivel,
  listarAgentesVisiveis,
  toolsDoAgente,
  type AgenteRow,
} from "@/modules/agentes/server/operacoes";

function mapearAgentePublicado(agente: AgenteRow): AgenteMcp | null {
  if (agente.estado !== "PUBLICADO" || !agente.versao_publicada_id) return null;
  const versao = agente.versoes?.find((item) => item.id === agente.versao_publicada_id);
  if (!versao) return null;

  let snapshot: { nome?: string; descricao?: string | null } = {};
  try {
    snapshot = JSON.parse(versao.snapshot_json);
  } catch {
    return null;
  }

  return {
    id: agente.id,
    versaoId: versao.id,
    nome: snapshot.nome ?? agente.nome,
    descricao: snapshot.descricao ?? agente.descricao,
    instrucoes: versao.instrucoes,
    modeloRecomendado: versao.modelo_recomendado,
    tools: toolsDoAgente(versao.tools_json).map((tool) => tool.nome),
    autonomia: autonomiaDoAgente(versao.autonomia),
  };
}

export async function resolverAgenteMcp(
  contexto: ContextoOperacao,
  headerAgente: string | null,
): Promise<AgenteMcp | null> {
  const id = headerAgente ?? contexto.id_agente;
  if (!id) return null;
  const agente = await buscarAgenteVisivel(contexto, id);
  return agente ? mapearAgentePublicado(agente) : null;
}

export async function listarAgentesMcp(
  contexto: ContextoOperacao,
): Promise<readonly AgenteMcp[]> {
  const agentes = await listarAgentesVisiveis(contexto);
  return agentes.flatMap((agente) => {
    const publicado = mapearAgentePublicado(agente);
    return publicado ? [publicado] : [];
  });
}
