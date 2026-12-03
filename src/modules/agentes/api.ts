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

import { gerarEndpointMcp } from "./configuracao-clientes";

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

export function renomearChaveApi(id: string, nome: string) {
  return requisicao<{ chave: ChaveApi }>(`/api/chaves-api/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ nome }) }, "Não foi possível renomear a API key.");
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

export type ParametrosTesteConexaoMcp = {
  endpoint?: string;
  segredo: string;
  agenteId?: string;
  origem?: string;
};

export type ResultadoTesteConexaoMcp = {
  ok: boolean;
  totalTools: number;
  nomesTools: string[];
  correlationId?: string;
  erro?: string;
  codigo?: string;
};

type JsonRpcResponse = {
  jsonrpc: "2.0";
  id?: number | string | null;
  result?: {
    protocolVersion?: string;
    capabilities?: Record<string, unknown>;
    serverInfo?: { name: string; version: string };
    tools?: Array<{ name: string; description?: string; inputSchema?: unknown }>;
  };
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
};

function parseSseEventos(texto: string): Array<{ event?: string; data: string; id?: string }> {
  const eventos: Array<{ event?: string; data: string; id?: string }> = [];
  const linhas = texto.split("\n");
  let eventoAtual: { event?: string; data: string; id?: string } = { data: "" };
  for (const linha of linhas) {
    if (linha === "") {
      if (eventoAtual.data.trim() !== "") {
        eventos.push(eventoAtual);
      }
      eventoAtual = { data: "" };
      continue;
    }
    if (linha.startsWith("event:")) {
      eventoAtual.event = linha.slice(6).trim();
    } else if (linha.startsWith("data:")) {
      eventoAtual.data += (eventoAtual.data ? "\n" : "") + linha.slice(5).trim();
    } else if (linha.startsWith("id:")) {
      eventoAtual.id = linha.slice(3).trim();
    }
  }
  if (eventoAtual.data.trim() !== "") {
    eventos.push(eventoAtual);
  }
  return eventos;
}

function extrairJsonDeResposta(resposta: Response): Promise<unknown> {
  const contentType = resposta.headers.get("content-type") || "";
  if (contentType.includes("text/event-stream")) {
    return resposta.text().then((texto) => {
      const eventos = parseSseEventos(texto);
      for (const evento of eventos) {
        if (evento.event === "message" || !evento.event) {
          try {
            return JSON.parse(evento.data);
          } catch {
            continue;
          }
        }
      }
      throw new Error("Nenhuma mensagem JSON válida no stream SSE");
    });
  }
  return resposta.json().catch(() => null);
}

function criarRequisicaoJsonRpc(method: string, params: Record<string, unknown>, id?: number): string {
  const body: Record<string, unknown> = {
    jsonrpc: "2.0",
    method,
    params,
  };
  if (id !== undefined) {
    body.id = id;
  }
  return JSON.stringify(body);
}

export async function testarConexaoMcp(parametros: ParametrosTesteConexaoMcp): Promise<ResultadoTesteConexaoMcp> {
  const { endpoint: endpointParametro, segredo, agenteId, origem } = parametros;

  const endpoint = endpointParametro || gerarEndpointMcp(origem || (typeof window !== "undefined" ? window.location.origin : ""));

  if (!endpoint) {
    return { ok: false, totalTools: 0, nomesTools: [], erro: "Não foi possível determinar o endpoint MCP.", codigo: "ENDPOINT_INDEFINIDO" };
  }

  const headersIniciais: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    Authorization: `Bearer ${segredo}`,
  };
  if (agenteId) {
    headersIniciais["X-MCP-Agent-ID"] = agenteId;
  }

  let sessionId: string | null = null;
  let correlationId: string | undefined;

  try {
    // 1. initialize
    const respostaInit = await fetch(endpoint, {
      method: "POST",
      headers: headersIniciais,
      body: criarRequisicaoJsonRpc("initialize", {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "crm-consorcio-teste", version: "1.0.0" },
      }, 1),
      cache: "no-store",
    });

    correlationId = respostaInit.headers.get("x-correlation-id") || respostaInit.headers.get("correlation-id") || undefined;

    if (!respostaInit.ok) {
      let codigo = `HTTP_${respostaInit.status}`;
      if (respostaInit.status === 401) codigo = "HTTP_401";
      else if (respostaInit.status === 403) codigo = "HTTP_403";
      else if (respostaInit.status === 404) codigo = "HTTP_404";
      else if (respostaInit.status >= 500) codigo = "HTTP_5XX";

      let erro = `Falha ao inicializar sessão MCP (${respostaInit.status}).`;
      try {
        const erroJson = await respostaInit.json();
        if (erroJson?.erro) erro = erroJson.erro;
      } catch {
        // ignora erro de parse
      }
      return { ok: false, totalTools: 0, nomesTools: [], erro, codigo, correlationId };
    }

    sessionId = respostaInit.headers.get("mcp-session-id");
    if (!sessionId) {
      return { ok: false, totalTools: 0, nomesTools: [], erro: "Servidor não retornou Mcp-Session-Id.", codigo: "SESSAO_SEM_ID", correlationId };
    }

    const jsonInit = (await extrairJsonDeResposta(respostaInit)) as JsonRpcResponse | null;
    if (!jsonInit || jsonInit.jsonrpc !== "2.0" || jsonInit.error || !jsonInit.result?.protocolVersion) {
      const erroMsg = jsonInit?.error?.message || "Resposta de inicialização inválida.";
      return { ok: false, totalTools: 0, nomesTools: [], erro: erroMsg, codigo: "INIT_INVALIDO", correlationId };
    }

    const headersComSessao = { ...headersIniciais, "Mcp-Session-Id": sessionId };

    // 2. notifications/initialized (sem id, notification)
    const respostaInitialized = await fetch(endpoint, {
      method: "POST",
      headers: headersComSessao,
      body: criarRequisicaoJsonRpc("notifications/initialized", {}),
      cache: "no-store",
    });

    if (!respostaInitialized.ok) {
      // Cleanup antes de retornar erro
      try {
        await fetch(endpoint, {
          method: "DELETE",
          headers: headersComSessao,
          cache: "no-store",
        });
      } catch {
        // cleanup best-effort
      }
      return { ok: false, totalTools: 0, nomesTools: [], erro: "Falha ao notificar sessão inicializada.", codigo: "INITIALIZED_FALHA", correlationId };
    }

    // 3. tools/list
    const respostaTools = await fetch(endpoint, {
      method: "POST",
      headers: { ...headersComSessao, Accept: "application/json, text/event-stream" },
      body: criarRequisicaoJsonRpc("tools/list", {}, 2),
      cache: "no-store",
    });

    correlationId = respostaTools.headers.get("x-correlation-id") || respostaTools.headers.get("correlation-id") || correlationId;

    if (!respostaTools.ok) {
      let codigo = `HTTP_${respostaTools.status}`;
      if (respostaTools.status === 401) codigo = "HTTP_401";
      else if (respostaTools.status === 403) codigo = "HTTP_403";
      else if (respostaTools.status === 404) codigo = "HTTP_404";
      else if (respostaTools.status >= 500) codigo = "HTTP_5XX";

      let erro = `Falha ao listar tools (${respostaTools.status}).`;
      try {
        const erroJson = await respostaTools.json();
        if (erroJson?.erro) erro = erroJson.erro;
      } catch {
        // ignora erro de parse
      }

      // Cleanup da sessão antes de retornar erro
      if (sessionId) {
        try {
          await fetch(endpoint, {
            method: "DELETE",
            headers: headersComSessao,
            cache: "no-store",
          });
        } catch {
          // cleanup best-effort
        }
      }

      return { ok: false, totalTools: 0, nomesTools: [], erro, codigo, correlationId };
    }

    const jsonTools = (await extrairJsonDeResposta(respostaTools)) as JsonRpcResponse | null;
    let tools: Array<{ name: string }> = [];
    if (jsonTools && jsonTools.jsonrpc === "2.0" && !jsonTools.error && jsonTools.result?.tools) {
      tools = jsonTools.result.tools as Array<{ name: string }>;
    } else if (jsonTools?.error) {
      // Cleanup da sessão antes de retornar erro
      if (sessionId) {
        try {
          await fetch(endpoint, {
            method: "DELETE",
            headers: headersComSessao,
            cache: "no-store",
          });
        } catch {
          // cleanup best-effort
        }
      }
      return { ok: false, totalTools: 0, nomesTools: [], erro: jsonTools.error.message, codigo: "RPC_ERROR", correlationId };
    }

    const nomesTools = tools.map((t) => t.name).filter(Boolean);

    // 4. cleanup DELETE
    try {
      await fetch(endpoint, {
        method: "DELETE",
        headers: headersComSessao,
        cache: "no-store",
      });
    } catch {
      // cleanup best-effort
    }

    return { ok: true, totalTools: nomesTools.length, nomesTools, correlationId };
  } catch {
    if (sessionId) {
      try {
        await fetch(endpoint, {
          method: "DELETE",
          headers: { ...headersIniciais, "Mcp-Session-Id": sessionId },
          cache: "no-store",
        });
      } catch {
        // cleanup best-effort
      }
    }
    return { ok: false, totalTools: 0, nomesTools: [], erro: "Falha de conexão ao testar MCP.", codigo: "REDE", correlationId };
  }
}