import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renomearChaveApi, testarConexaoMcp } from "./api";

const ENDPOINT = "https://crm.exemplo.com/api/mcp";
const SEGREDO = "mcp_0123456789ab_segredo-de-teste";
const AGENTE_ID = "agente-abc-123";

type FetchMock = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
const fetchMock = vi.fn<FetchMock>();

function resposta(body?: unknown, options: { status?: number; headers?: Record<string, string>; raw?: string } = {}) {
  const status = options.status ?? 200;
  return new Response(options.raw ?? (body === undefined ? null : JSON.stringify(body)), {
    status,
    headers: { "content-type": "application/json", ...options.headers },
  });
}

function bodyDaChamada(chamada: Parameters<FetchMock>[1]) {
  return JSON.parse(String(chamada?.body)) as { method?: string; id?: number; params?: Record<string, unknown> };
}

function mockProtocolo({
  tools = [{ name: "crm_stages_list" }],
  sse = false,
  statusTools,
  erroRedeTools = false,
  multiline = false,
}: {
  tools?: Array<{ name: string }>;
  sse?: boolean;
  statusTools?: number;
  erroRedeTools?: boolean;
  multiline?: boolean;
} = {}) {
  function eventoSse(payload: unknown) {
    const texto = JSON.stringify(payload, null, multiline ? 2 : undefined);
    return texto.split("\n").map((linha) => `data: ${linha}`).join("\n");
  }
  fetchMock.mockImplementation(async (_input, init) => {
    if (init?.method === "DELETE") return resposta(undefined, { status: 204 });
    const body = bodyDaChamada(init);
    if (body.method === "initialize") {
      const result = { protocolVersion: "2025-03-26", capabilities: {}, serverInfo: { name: "crm", version: "1" } };
      if (sse) {
        return resposta(undefined, {
          headers: { "content-type": "text/event-stream", "mcp-session-id": "sessao-1", "x-correlation-id": "corr-1" },
          raw: `event: message\n${eventoSse({ jsonrpc: "2.0", id: 1, result })}\n\n`,
        });
      }
      return resposta({ jsonrpc: "2.0", id: 1, result }, { headers: { "mcp-session-id": "sessao-1", "x-correlation-id": "corr-1" } });
    }
    if (body.method === "notifications/initialized") return resposta(undefined, { status: 202 });
    if (body.method === "tools/list") {
      if (erroRedeTools) throw new Error("rede indisponível");
      if (statusTools) return resposta({ erro: "Sessão não encontrada." }, { status: statusTools });
      const result = { tools };
      if (sse) {
        return resposta(undefined, {
          headers: { "content-type": "text/event-stream" },
          raw: `event: message\n${eventoSse({ jsonrpc: "2.0", id: 2, result })}\n\n`,
        });
      }
      return resposta({ jsonrpc: "2.0", id: 2, result });
    }
    throw new Error("Chamada não mockada");
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("renomearChaveApi", () => {
  it("usa o contrato PATCH e desembrulha a chave retornada", async () => {
    fetchMock.mockResolvedValue(resposta({ chave: { id: "chave-1", nome: "Notebook" } }));

    const resultado = await renomearChaveApi("chave-1", "Notebook");

    expect(resultado).toMatchObject({ ok: true, dados: { chave: { id: "chave-1", nome: "Notebook" } } });
    expect(fetchMock).toHaveBeenCalledWith("/api/chaves-api/chave-1", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ nome: "Notebook" }) }));
  });
});

describe("testarConexaoMcp", () => {
  it("executa initialize, initialized, tools/list e DELETE no mesmo endpoint", async () => {
    mockProtocolo({ tools: [{ name: "crm_stages_list" }, { name: "crm_leads_list" }] });

    const resultado = await testarConexaoMcp({ endpoint: ENDPOINT, segredo: SEGREDO });

    expect(resultado).toMatchObject({ ok: true, totalTools: 2, nomesTools: ["crm_stages_list", "crm_leads_list"], correlationId: "corr-1" });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    const chamadas = fetchMock.mock.calls;
    expect(chamadas.every((chamada) => chamada[0] === ENDPOINT)).toBe(true);
    expect(bodyDaChamada(chamadas[0][1])).toMatchObject({ id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } });
    expect(bodyDaChamada(chamadas[1][1])).toEqual({ jsonrpc: "2.0", method: "notifications/initialized", params: {} });
    expect(bodyDaChamada(chamadas[2][1])).toMatchObject({ id: 2, method: "tools/list" });
    expect(chamadas[3][1]?.method).toBe("DELETE");
  });

  it("interpreta respostas SSE com campos data multilinha", async () => {
    mockProtocolo({ sse: true, multiline: true, tools: [{ name: "crm_leads_list" }] });

    const resultado = await testarConexaoMcp({ endpoint: ENDPOINT, segredo: SEGREDO });

    expect(resultado).toMatchObject({ ok: true, totalTools: 1, nomesTools: ["crm_leads_list"] });
  });

  it("mapeia 401 no initialize", async () => {
    fetchMock.mockResolvedValue(resposta({ erro: "Credencial inválida ou expirada." }, { status: 401 }));

    const resultado = await testarConexaoMcp({ endpoint: ENDPOINT, segredo: SEGREDO });

    expect(resultado).toMatchObject({ ok: false, codigo: "HTTP_401", erro: "Credencial inválida ou expirada." });
  });

  it("mapeia 403 no initialize", async () => {
    fetchMock.mockResolvedValue(resposta({ erro: "Sem permissão." }, { status: 403 }));

    const resultado = await testarConexaoMcp({ endpoint: ENDPOINT, segredo: SEGREDO });

    expect(resultado).toMatchObject({ ok: false, codigo: "HTTP_403", erro: "Sem permissão." });
  });

  it("mapeia 404 da sessão e faz cleanup", async () => {
    mockProtocolo({ statusTools: 404 });

    const resultado = await testarConexaoMcp({ endpoint: ENDPOINT, segredo: SEGREDO });

    expect(resultado).toMatchObject({ ok: false, codigo: "HTTP_404" });
    expect(fetchMock.mock.calls.some((chamada) => chamada[1]?.method === "DELETE")).toBe(true);
  });

  it("retorna catálogo vazio sem transformar em erro de credencial", async () => {
    mockProtocolo({ tools: [] });

    const resultado = await testarConexaoMcp({ endpoint: ENDPOINT, segredo: SEGREDO });

    expect(resultado).toMatchObject({ ok: true, totalTools: 0, nomesTools: [] });
  });

  it("retorna erro quando não consegue determinar o endpoint", async () => {
    const resultado = await testarConexaoMcp({ segredo: SEGREDO });

    expect(resultado).toMatchObject({ ok: false, codigo: "ENDPOINT_INDEFINIDO" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("deriva o endpoint da origem mesmo quando ela contém path", async () => {
    mockProtocolo();

    const resultado = await testarConexaoMcp({ segredo: SEGREDO, origem: "https://crm.exemplo.com/agentes?secao=conexao" });

    expect(resultado.ok).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe(ENDPOINT);
  });

  it("inclui X-MCP-Agent-ID somente quando informado", async () => {
    mockProtocolo();
    await testarConexaoMcp({ endpoint: ENDPOINT, segredo: SEGREDO, agenteId: AGENTE_ID });
    const headersComAgente = fetchMock.mock.calls[0][1]?.headers as Record<string, string>;
    expect(headersComAgente["X-MCP-Agent-ID"]).toBe(AGENTE_ID);

    fetchMock.mockClear();
    mockProtocolo();
    await testarConexaoMcp({ endpoint: ENDPOINT, segredo: SEGREDO });
    const headersSemAgente = fetchMock.mock.calls[0][1]?.headers as Record<string, string>;
    expect(headersSemAgente["X-MCP-Agent-ID"]).toBeUndefined();
  });

  it("faz cleanup quando tools/list falha por rede", async () => {
    mockProtocolo({ erroRedeTools: true });

    const resultado = await testarConexaoMcp({ endpoint: ENDPOINT, segredo: SEGREDO });

    expect(resultado).toMatchObject({ ok: false, codigo: "REDE" });
    expect(fetchMock.mock.calls.some((chamada) => chamada[1]?.method === "DELETE")).toBe(true);
  });

  it("não escreve o segredo nos logs", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    mockProtocolo();

    await testarConexaoMcp({ endpoint: ENDPOINT, segredo: SEGREDO });

    const logs = [...log.mock.calls, ...error.mock.calls].flat().join(" ");
    expect(logs).not.toContain(SEGREDO);
  });
});
