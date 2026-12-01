import { describe, expect, it, vi } from "vitest";
import * as z from "zod/v4";
import { LATEST_PROTOCOL_VERSION } from "@modelcontextprotocol/server";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import type { DadosAuditoriaMcp } from "@/lib/mcp/auditoria";
import { comporRegistroMcp } from "@/lib/mcp/registro";
import {
  criarAdapterMcp,
  type AgenteMcp,
  type DependenciasMcp,
  type PortaAuditoriaMcp,
  type PortaIdempotenciaMcp,
} from "@/lib/mcp/adapter";

const contexto: ContextoOperacao = {
  id_usuario: "empresa-1",
  id_titular: "empresa-1",
  tipo_titular: "CONTA_EMPRESA",
  id_empresa: "empresa-1",
  perfil: "EMPRESA",
  id_pdv: null,
  id_chave_api: "chave-1",
  id_agente: "agente-1",
  origem: "MCP",
  correlation_id: "corr-fixture",
  permitir_outbound_whatsapp: false,
};

const agente: AgenteMcp = {
  id: "agente-1",
  versaoId: "versao-1",
  nome: "Operação CRM",
  descricao: "Consulta e opera o CRM.",
  instrucoes: "Use somente as tools permitidas.",
  modeloRecomendado: null,
  tools: ["crm_leads_list", "crm_lead_create"],
  autonomia: {
    read: "AUTONOMA",
    write: "APROVAR",
    sensitive: "APROVAR",
    destructive: "APROVAR",
    financial_write: "APROVAR",
  },
};

function requisicao(body: unknown, headers?: Record<string, string>) {
  return new Request("https://crm.test/api/mcp", {
    method: "POST",
    headers: {
      authorization: "Bearer segredo-teste",
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

function mensagem(method: string, params?: unknown, id: string | number = 1) {
  return { jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) };
}

function initialize(id: string | number = 1) {
  return mensagem("initialize", {
    protocolVersion: LATEST_PROTOCOL_VERSION,
    capabilities: {},
    clientInfo: { name: "contrato-teste", version: "1.0.0" },
  }, id);
}

async function json(response: Response) {
  return await response.json() as {
    result?: Record<string, unknown>;
    error?: { code: number; message: string; data?: unknown };
  };
}

function fixture(overrides?: {
  ambiente?: NodeJS.ProcessEnv;
  resolverChave?: DependenciasMcp["resolverChave"];
  resolverAgente?: DependenciasMcp["resolverAgente"];
  executar?: (contexto: ContextoOperacao, args: unknown) => Promise<ResultadoOperacao<unknown>>;
}) {
  const executar = vi.fn<(
    contexto: ContextoOperacao,
    args: unknown,
  ) => Promise<ResultadoOperacao<unknown>>>(
    overrides?.executar ?? (async () => ({ ok: true, dados: { leads: [] } })),
  );
  const registro = comporRegistroMcp([{
    schemas: {
      crm_leads_list: z.object({ limit: z.number().int().positive().optional() }),
      crm_lead_create: z.object({
        nome: z.string().min(1),
      }),
    },
    handlers: { crm_leads_list: executar, crm_lead_create: executar },
  }]);
  const auditoria = {
    registrar: vi.fn<any>(async (_contexto: ContextoOperacao, _dados: DadosAuditoriaMcp) => undefined),
    executarMutacao: vi.fn<any>(async (
      _contexto: ContextoOperacao,
      _dados: DadosAuditoriaMcp,
      mutacao: (tx: unknown) => Promise<unknown>,
    ) => await mutacao(undefined)),
  };
  const rateLimit = {
    consumir: vi.fn<any>(async () => ({
      permitido: true,
      limite: 120,
      restante: 119,
      reiniciaEm: new Date("2026-01-01T00:01:00.000Z"),
      retryAfterSegundos: 0,
    })),
  };
  const aprovacao = {
    solicitar: vi.fn<any>(async () => ({
      id: "00000000-0000-4000-8000-000000000001",
      tipo_recurso: "leads",
      id_recurso: null,
      resumo_redigido: "Solicitação para crm_lead_create",
      expira_em: new Date("2026-01-01T00:15:00.000Z"),
    })),
    consumir: vi.fn<any>(async () => ({})),
  };
  const idempotencia = {
    executar: vi.fn<any>(async (
      _tx: unknown,
      _contexto: ContextoOperacao,
      _entrada: unknown,
      mutacao: () => Promise<unknown>,
    ) => ({ resultado: await mutacao(), idempotente: false })),
  };
  const dependencias: DependenciasMcp = {
    ambiente: {
      NODE_ENV: "test",
      MCP_ENABLED: "true",
      MCP_MODE: "read",
      MCP_TOOLS_ENABLED: "crm_leads_list,crm_lead_create",
      MCP_MAX_BODY_BYTES: "16384",
      ...overrides?.ambiente,
    },
    registro,
    resolverChave: overrides?.resolverChave ?? vi.fn<any>(async () => ({ ok: true as const, contexto })),
    resolverAgente: overrides?.resolverAgente ?? vi.fn<any>(async () => agente),
    listarAgentes: vi.fn<any>(async () => [agente]),
    rateLimit,
    auditoria: {
      ...auditoria,
      executarMutacao: auditoria.executarMutacao as PortaAuditoriaMcp["executarMutacao"],
    },
    aprovacao,
    idempotencia: {
      executar: idempotencia.executar as PortaIdempotenciaMcp["executar"],
    },
    lerRecursoTemporario: vi.fn<any>(async () => null),
  };
  return { dependencias, executar, auditoria, rateLimit, aprovacao, idempotencia };
}

describe("protocolo MCP", () => {
  it("inicializa com sessão persistente e lista tools na mesma sessão", async () => {
    const { dependencias } = fixture();
    const adapter = criarAdapterMcp(dependencias);

    const response = await adapter(requisicao(initialize()));
    const body = await json(response);
    const sessionId = response.headers.get("mcp-session-id");

    expect(response.status).toBe(200);
    expect(sessionId).toEqual(expect.any(String));
    expect(body.result).toMatchObject({
      protocolVersion: LATEST_PROTOCOL_VERSION,
      serverInfo: { name: "crm-consorcio", version: "1.0.0" },
    });
    expect(dependencias.resolverChave).toHaveBeenCalledWith("segredo-teste", expect.any(String));

    const listagem = await json(await adapter(requisicao(
      mensagem("tools/list", {}, 2),
      { "mcp-session-id": sessionId! },
    )));
    expect(listagem.result).toMatchObject({
      tools: [{ name: "crm_leads_list" }],
    });
  });

  it("lista somente a interseção global, agente, perfil e modo", async () => {
    const { dependencias } = fixture();
    const adapter = criarAdapterMcp(dependencias);

    const response = await adapter(requisicao(mensagem("tools/list", {}, 2)));
    const body = await json(response);

    expect(response.status).toBe(200);
    expect(body.result).toMatchObject({
      tools: [{ name: "crm_leads_list", description: expect.any(String) }],
    });
  });

  it("executa leitura válida com rate limit e auditoria de início/fim", async () => {
    const { dependencias, executar, auditoria, rateLimit } = fixture();
    const adapter = criarAdapterMcp(dependencias);

    const response = await adapter(requisicao(mensagem("tools/call", {
      name: "crm_leads_list",
      arguments: { limit: 10 },
    }, 3)));
    const body = await json(response);
    const result = body.result as {
      isError?: boolean;
      content: Array<{ text: string }>;
    };

    expect(response.status).toBe(200);
    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0].text)).toEqual({ leads: [] });
    expect(executar).toHaveBeenCalledWith(expect.objectContaining({
      id_chave_api: "chave-1",
      id_agente: "agente-1",
      correlation_id: expect.any(String),
      permitir_outbound_whatsapp: false,
    }), { limit: 10 });
    expect(rateLimit.consumir).toHaveBeenCalledWith({
      idChaveApi: "chave-1",
      categoria: "read",
    });
    expect(auditoria.registrar).toHaveBeenCalledTimes(2);
    expect(auditoria.registrar.mock.calls[0][1]).toMatchObject({
      tool: "crm_leads_list",
      categoria: "read",
      resultado: "INICIADA",
      finalizadoEm: null,
    });
    expect(auditoria.registrar.mock.calls[1][1]).toMatchObject({
      tool: "crm_leads_list",
      resultado: "SUCESSO",
      finalizadoEm: expect.any(Date),
    });
  });

  it("retorna validação isError com campo e correlationId sem tocar o domínio", async () => {
    const { dependencias, executar } = fixture();
    const adapter = criarAdapterMcp(dependencias);

    const response = await adapter(requisicao(mensagem("tools/call", {
      name: "crm_leads_list",
      arguments: { limit: -1 },
    }, 4)));
    const body = await json(response);
    const result = body.result as { isError: boolean; content: Array<{ text: string }> };
    const erro = JSON.parse(result.content[0].text);

    expect(result.isError).toBe(true);
    expect(erro).toMatchObject({
      codigo: "VALIDACAO",
      detalhes: { campo: "limit" },
      correlationId: expect.any(String),
    });
    expect(executar).not.toHaveBeenCalled();
  });

  it("expõe o catálogo em shadow mas nega a chamada sem domínio", async () => {
    const { dependencias, executar, rateLimit } = fixture({
      ambiente: { MCP_MODE: "shadow" },
    });
    const adapter = criarAdapterMcp(dependencias);

    const listagem = await json(await adapter(requisicao(mensagem("tools/list", {}, 5))));
    const response = await adapter(requisicao(mensagem("tools/call", {
      name: "crm_leads_list",
      arguments: {},
    }, 6)));
    const body = await json(response);
    const result = body.result as { isError: boolean; content: Array<{ text: string }> };
    const erro = JSON.parse(result.content[0].text);

    expect(listagem.result).toMatchObject({
      tools: [{ name: "crm_leads_list" }, { name: "crm_lead_create" }],
    });
    expect(result.isError).toBe(true);
    expect(erro).toMatchObject({ codigo: "SHADOW_ONLY", correlationId: expect.any(String) });
    expect(executar).not.toHaveBeenCalled();
    expect(rateLimit.consumir).not.toHaveBeenCalled();
  });

  it("rejeita bearer ausente ou inválido antes do SDK", async () => {
    const semCredencial = fixture();
    const adapterSemCredencial = criarAdapterMcp(semCredencial.dependencias);

    const ausente = await adapterSemCredencial(requisicao(initialize(), { authorization: "" }));

    expect(ausente.status).toBe(401);
    expect(ausente.headers.get("www-authenticate")).toBe("Bearer");
    expect(semCredencial.dependencias.resolverChave).not.toHaveBeenCalled();

    const invalida = fixture({
      resolverChave: vi.fn<any>(async () => ({
        ok: false as const,
        status: 401 as const,
        codigo: "NAO_AUTENTICADO",
        erro: "Credencial inválida ou expirada.",
      })),
    });
    const response = await criarAdapterMcp(invalida.dependencias)(requisicao(initialize()));

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe("Bearer");
    expect(invalida.executar).not.toHaveBeenCalled();
  });

  it("aplica o limite real do transporte mesmo sem Content-Length", async () => {
    const { dependencias, executar } = fixture({
      ambiente: { MCP_MAX_BODY_BYTES: "128" },
    });
    const adapter = criarAdapterMcp(dependencias);
    const request = requisicao(initialize());
    request.headers.delete("content-length");

    const response = await adapter(request);

    expect(response.status).toBe(413);
    expect(executar).not.toHaveBeenCalled();
  });

  it("nega tool desconhecida e catálogo vazio sem agente válido", async () => {
    const desconhecida = fixture();
    const responseDesconhecida = await criarAdapterMcp(desconhecida.dependencias)(
      requisicao(mensagem("tools/call", { name: "crm_whatsapp_send", arguments: {} }, 7)),
    );
    const bodyDesconhecida = await json(responseDesconhecida);
    const resultDesconhecida = bodyDesconhecida.result as {
      isError: boolean;
      content: Array<{ text: string }>;
    };

    expect(resultDesconhecida.isError).toBe(true);
    expect(JSON.parse(resultDesconhecida.content[0].text)).toMatchObject({
      codigo: "NAO_ENCONTRADO",
      correlationId: expect.any(String),
    });
    expect(desconhecida.executar).not.toHaveBeenCalled();

    const semAgente = fixture({ resolverAgente: vi.fn<any>(async () => null) });
    const adapter = criarAdapterMcp(semAgente.dependencias);
    const listagem = await json(await adapter(requisicao(mensagem("tools/list", {}, 8))));
    const chamada = await json(await adapter(requisicao(mensagem("tools/call", {
      name: "crm_leads_list",
      arguments: {},
    }, 9))));

    const resultadoSemAgente = chamada.result as { isError: boolean };
    expect(listagem.result).toEqual({ tools: [] });
    expect(resultadoSemAgente.isError).toBe(true);
    expect(semAgente.executar).not.toHaveBeenCalled();
  });

  it("rejeita sessão desconhecida e reutiliza somente a sessão inicializada", async () => {
    const { dependencias } = fixture();
    const adapter = criarAdapterMcp(dependencias);

    const primeira = await adapter(requisicao(initialize(10)));
    const sessionId = primeira.headers.get("mcp-session-id");
    const segunda = await adapter(requisicao(
      mensagem("tools/list", {}, 11),
      { "mcp-session-id": sessionId! },
    ));
    const desconhecida = await adapter(requisicao(
      mensagem("tools/list", {}, 12),
      { "mcp-session-id": "00000000-0000-4000-8000-000000000000" },
    ));

    expect(primeira.status).toBe(200);
    expect(sessionId).toEqual(expect.any(String));
    expect(segunda.status).toBe(200);
    expect(desconhecida.status).toBe(404);
    expect(dependencias.resolverChave).toHaveBeenCalledTimes(3);
    expect(dependencias.resolverAgente).toHaveBeenCalledTimes(3);
  });

  it("invalida a sessão quando a versão do agente muda", async () => {
    let chamadas = 0;
    const resolverAgente = vi.fn<DependenciasMcp["resolverAgente"]>(async () => ({
      ...agente,
      versaoId: `versao-${++chamadas}`,
    }));
    const { dependencias } = fixture({ resolverAgente });
    const adapter = criarAdapterMcp(dependencias);

    const primeira = await adapter(requisicao(initialize(20)));
    const sessionId = primeira.headers.get("mcp-session-id");
    const segunda = await adapter(requisicao(
      mensagem("tools/list", {}, 21),
      { "mcp-session-id": sessionId! },
    ));

    expect(primeira.status).toBe(200);
    expect(segunda.status).toBe(403);
  });

  it("executa mutação diretamente com chave de idempotência, sem aprovação por categoria", async () => {
    const { dependencias, executar, aprovacao, idempotencia, auditoria } = fixture({
      ambiente: { MCP_MODE: "approved_write" },
    });
    const adapter = criarAdapterMcp(dependencias);
    const chaveIdempotencia = "550e8400-e29b-41d4-a716-446655440000";

    const resposta = await json(await adapter(requisicao(mensagem("tools/call", {
      name: "crm_lead_create",
      arguments: { nome: "Lead teste", chave_idempotencia: chaveIdempotencia },
    }, 12))));
    const resultado = resposta.result as { isError?: boolean };

    expect(resultado.isError).toBeUndefined();
    expect(executar).toHaveBeenCalledWith(expect.any(Object), { nome: "Lead teste" });
    expect(idempotencia.executar).toHaveBeenCalledTimes(1);
    expect(auditoria.executarMutacao).toHaveBeenCalledTimes(1);
    expect(aprovacao.solicitar).not.toHaveBeenCalled();
  });

  it("expõe agentes permitidos como prompts e resources", async () => {
    const { dependencias } = fixture();
    const adapter = criarAdapterMcp(dependencias);

    const prompts = await json(await adapter(requisicao(mensagem("prompts/list", {}, 14))));
    const prompt = await json(await adapter(requisicao(mensagem("prompts/get", {
      name: "agente:agente-1",
      arguments: {},
    }, 15))));
    const resources = await json(await adapter(requisicao(mensagem("resources/list", {}, 16))));
    const resource = await json(await adapter(requisicao(mensagem("resources/read", {
      uri: "crm://agentes/agente-1",
    }, 17))));

    expect(prompts.result).toMatchObject({ prompts: [{ name: "agente:agente-1" }] });
    expect(prompt.result).toMatchObject({
      messages: [{ role: "user", content: { text: expect.stringContaining("APROVAR") } }],
    });
    expect(resources.result).toMatchObject({
      resources: [{ uri: "crm://agentes/agente-1", mimeType: "application/json" }],
    });
    expect(resource.result).toMatchObject({
      contents: [{ uri: "crm://agentes/agente-1", text: expect.stringContaining("versao-1") }],
    });
    expect(dependencias.listarAgentes).toHaveBeenCalled();
  });

  it("lê recurso temporário pela porta injetada", async () => {
    const { dependencias } = fixture();
    vi.mocked(dependencias.lerRecursoTemporario).mockResolvedValue({
      conteudo: Buffer.from("sqlite-controlado"),
      mime_type: "application/vnd.sqlite3",
    });
    const adapter = criarAdapterMcp(dependencias);

    const response = await json(await adapter(requisicao(mensagem("resources/read", {
      uri: "crm://backup/backup-1",
    }, 18))));
    const result = response.result as {
      contents: Array<{ uri: string; mimeType: string; blob: string }>;
    };

    expect(result.contents[0]).toEqual({
      uri: "crm://backup/backup-1",
      mimeType: "application/vnd.sqlite3",
      blob: Buffer.from("sqlite-controlado").toString("base64"),
    });
    expect(dependencias.lerRecursoTemporario).toHaveBeenCalledWith(
      expect.objectContaining({ id_chave_api: "chave-1" }),
      "crm://backup/backup-1",
    );
  });

  it("mapeia rate limit para 429 com Retry-After sem executar o domínio", async () => {
    const { dependencias, rateLimit, executar } = fixture();
    rateLimit.consumir.mockResolvedValue({
      permitido: false,
      limite: 120,
      restante: 0,
      reiniciaEm: new Date("2026-01-01T00:01:00.000Z"),
      retryAfterSegundos: 42,
    });
    const adapter = criarAdapterMcp(dependencias);

    const response = await adapter(requisicao(mensagem("tools/call", {
      name: "crm_leads_list",
      arguments: {},
    }, 19)));

    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("42");
    expect(executar).not.toHaveBeenCalled();
  });

  it("rejeita JSON malformado sem executar tool", async () => {
    const { dependencias, executar } = fixture();
    const adapter = criarAdapterMcp(dependencias);
    const request = new Request("https://crm.test/api/mcp", {
      method: "POST",
      headers: {
        authorization: "Bearer segredo-teste",
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: '{"jsonrpc":',
    });

    const response = await adapter(request);

    expect(response.status).toBe(400);
    expect(executar).not.toHaveBeenCalled();
  });

  it("converte falha inesperada em erro genérico com correlationId", async () => {
    const { dependencias } = fixture({
      executar: async () => { throw new Error("detalhe interno que não deve vazar"); },
    });
    const adapter = criarAdapterMcp(dependencias);

    const response = await json(await adapter(requisicao(mensagem("tools/call", {
      name: "crm_leads_list",
      arguments: {},
    }, 20))));
    const result = response.result as { isError: boolean; content: Array<{ text: string }> };
    const erro = JSON.parse(result.content[0].text);

    expect(result.isError).toBe(true);
    expect(erro).toEqual({
      codigo: "ERRO_INTERNO",
      erro: "Erro interno.",
      correlationId: expect.any(String),
    });
    expect(result.content[0].text).not.toContain("detalhe interno");
  });
});
