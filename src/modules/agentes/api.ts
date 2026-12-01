import type {
  Agente,
  AgenteEntrada,
  ChaveApi,
  ChaveApiCriada,
  ChaveApiEntrada,
  EventoAuditoria,
  FiltrosAuditoria,
  Paginacao,
  ResultadoApi,
  ResultadoTeste,
} from "./types";

type ErroResposta = { erro?: string; codigo?: string; correlation_id?: string };

async function requisicao<T>(url: string, init?: RequestInit, fallback = "Não foi possível concluir a operação."): Promise<ResultadoApi<T>> {
  try {
    const resposta = await fetch(url, {
      ...init,
      headers: init?.body ? { "Content-Type": "application/json", ...init.headers } : init?.headers,
      cache: "no-store",
    });
    const json = (await resposta.json().catch(() => ({}))) as T & ErroResposta;
    if (!resposta.ok) {
      return {
        ok: false,
        erro: json.erro ?? fallback,
        codigo: json.codigo,
        correlationId: json.correlation_id,
      };
    }
    return { ok: true, dados: json };
  } catch {
    return { ok: false, erro: "Falha de conexão. Verifique sua rede e tente novamente." };
  }
}

export function listarAgentes() {
  return requisicao<{ agentes: Agente[] }>("/api/agentes", undefined, "Não foi possível carregar os agentes.");
}

export function criarAgente(payload: AgenteEntrada) {
  return requisicao<{ agente: Agente }>("/api/agentes", { method: "POST", body: JSON.stringify(payload) }, "Não foi possível salvar o rascunho.");
}

export function atualizarAgente(id: string, payload: AgenteEntrada) {
  return requisicao<{ agente: Agente }>(`/api/agentes/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(payload) }, "Não foi possível salvar o rascunho.");
}

export function publicarAgente(id: string) {
  return requisicao<{ agente: Agente; versao: number }>(`/api/agentes/${encodeURIComponent(id)}/publicar`, { method: "POST", body: "{}" }, "Não foi possível publicar o agente.");
}

export function alterarEstadoAgente(id: string, estado: "PUBLICADO" | "INATIVO") {
  return requisicao<{ agente: Agente }>(`/api/agentes/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ estado }) }, "Não foi possível alterar o estado do agente.");
}

export function testarAgente(id: string, payload: { tool: string; argumentos: Record<string, unknown>; dry_run: boolean; confirmar_destrutiva?: boolean; chave_idempotencia?: string }) {
  return requisicao<{ teste: ResultadoTeste }>(`/api/agentes/${encodeURIComponent(id)}/teste`, { method: "POST", body: JSON.stringify(payload) }, "Não foi possível testar o agente.");
}

export function listarChavesApi() {
  return requisicao<{ chaves: ChaveApi[] }>("/api/chaves-api", undefined, "Não foi possível carregar as API keys.");
}

export function criarChaveApi(payload: ChaveApiEntrada) {
  return requisicao<ChaveApiCriada>("/api/chaves-api", { method: "POST", body: JSON.stringify(payload) }, "Não foi possível criar a API key.");
}

export function revogarChaveApi(id: string) {
  return requisicao<{ id: string; estado: "REVOGADA" }>(`/api/chaves-api/${encodeURIComponent(id)}`, { method: "DELETE" }, "Não foi possível revogar a API key.");
}

export function rotacionarChaveApi(id: string) {
  return requisicao<ChaveApiCriada>(`/api/chaves-api/${encodeURIComponent(id)}/rotacionar`, { method: "POST", body: "{}" }, "Não foi possível rotacionar a API key.");
}

export function listarAuditoria(filtros: FiltrosAuditoria) {
  const query = new URLSearchParams({ pagina: String(filtros.pagina), limite: "25" });
  for (const campo of ["agente_id", "tool", "resultado", "de", "ate"] as const) {
    if (filtros[campo]) query.set(campo, filtros[campo]);
  }
  return requisicao<{ eventos: EventoAuditoria[]; paginacao: Paginacao }>(`/api/auditoria-mcp?${query}`, undefined, "Não foi possível carregar o histórico.");
}
