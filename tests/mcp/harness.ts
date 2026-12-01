import { randomUUID } from "node:crypto";
import { z } from "zod/v4";
import type { ContextoOperacao } from "@/lib/dominio";
import {
  criarAdapterMcp,
  type AgenteMcp,
  type AdapterMcp,
  type DependenciasMcp,
} from "@/lib/mcp/adapter";
import { executarMutacaoAuditada, registrarAuditoriaMcp } from "@/lib/mcp/auditoria";
import { consumirAprovacaoMcp, solicitarAprovacaoMcp } from "@/lib/mcp/aprovacao";
import { executarComIdempotenciaMcp } from "@/lib/mcp/idempotencia";
import { consumirRateLimitMcp } from "@/lib/mcp/rate-limit";
import { lerRecursoTemporarioMcp } from "@/lib/mcp/recursos-temporarios";
import { REGISTRO_MCP } from "@/lib/mcp/registro-completo";

// Dados reais do tenant de teste no banco copiado.
export const EMPRESA_TESTE = "834c47d3-6b43-47de-9278-4d2a3d699e7f";
export const ESTAGIO_NOVO_LEAD = "67072178-b30a-4ce3-aa8a-194c652163e8";
export const FUNCIONARIO_TESTE = "efce2c6e-530c-46b0-a029-8f12c493cc2e";

export function criarContexto(overrides: Partial<ContextoOperacao> = {}): ContextoOperacao {
  return {
    id_usuario: FUNCIONARIO_TESTE,
    id_titular: EMPRESA_TESTE,
    tipo_titular: "CONTA_EMPRESA",
    id_empresa: EMPRESA_TESTE,
    perfil: "EMPRESA",
    id_pdv: null,
    id_chave_api: "chave-integracao",
    id_agente: "agente-integracao",
    origem: "MCP",
    correlation_id: randomUUID(),
    permitir_outbound_whatsapp: false,
    ...overrides,
  };
}

const autonomia = {
  read: "AUTONOMA",
  write: "AUTONOMA",
  sensitive: "AUTONOMA",
  destructive: "AUTONOMA",
  financial_write: "AUTONOMA",
} as const;

export function criarAgente(tools: readonly string[]): AgenteMcp {
  return {
    id: "agente-integracao",
    versaoId: "versao-integracao",
    nome: "Integração",
    descricao: null,
    instrucoes: "Somente testes.",
    modeloRecomendado: null,
    tools,
    autonomia,
  };
}

export function criarHarness(options?: {
  contexto?: ContextoOperacao;
  agente?: AgenteMcp;
  modo?: "read" | "shadow" | "approved_write" | "full_write";
}): { adapter: AdapterMcp; contexto: ContextoOperacao; agente: AgenteMcp } {
  const contexto = options?.contexto ?? criarContexto();
  const agente = options?.agente ?? criarAgente([
    "crm_stages_list",
    "crm_leads_list",
    "crm_lead_create",
    "crm_lead_delete",
  ]);
  const dependencias: DependenciasMcp = {
    ambiente: {
      NODE_ENV: "test",
      MCP_ENABLED: "true",
      MCP_MODE: options?.modo ?? "full_write",
      MCP_TOOLS_ENABLED: agente.tools.join(","),
    },
    registro: REGISTRO_MCP,
    resolverChave: async () => ({ ok: true, contexto }),
    resolverAgente: async () => agente,
    listarAgentes: async () => [agente],
    rateLimit: { consumir: consumirRateLimitMcp },
    auditoria: { registrar: registrarAuditoriaMcp, executarMutacao: executarMutacaoAuditada },
    aprovacao: { solicitar: solicitarAprovacaoMcp, consumir: consumirAprovacaoMcp },
    idempotencia: { executar: executarComIdempotenciaMcp },
    lerRecursoTemporario: lerRecursoTemporarioMcp,
  };
  return { adapter: criarAdapterMcp(dependencias), contexto, agente };
}

export function requisicao(body: unknown, sessionId?: string): Request {
  return new Request("https://crm.test/api/mcp", {
    method: "POST",
    headers: {
      authorization: "Bearer teste-integracao",
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(sessionId ? { "mcp-session-id": sessionId } : {}),
    },
    body: JSON.stringify(body),
  });
}

// Limite externo: a resposta JSON-RPC é validada antes de qualquer acesso.
const ErroJsonRpc = z.object({ code: z.number(), message: z.string() });
const RespostaJsonRpc = z.object({
  result: z.record(z.string(), z.unknown()).optional(),
  error: ErroJsonRpc.optional(),
});
const ResultadoToolJson = z.object({
  isError: z.boolean().optional(),
  content: z.array(z.object({ text: z.string() })),
});
const ListaToolsJson = z.object({
  tools: z.array(z.object({ name: z.string() })),
});

export async function handshake(adapter: AdapterMcp): Promise<string> {
  const response = await adapter(requisicao({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "integracao", version: "1.0" },
    },
  }));
  const sessionId = response.headers.get("mcp-session-id");
  if (!sessionId) throw new Error(`initialize falhou: HTTP ${response.status}`);
  return sessionId;
}

export async function chamarTool(
  adapter: AdapterMcp,
  sessionId: string,
  nome: string,
  args: unknown,
): Promise<{ isError?: boolean; dados: unknown; erro?: unknown }> {
  const response = await adapter(requisicao({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: nome, arguments: args },
  }, sessionId));
  const corpo = RespostaJsonRpc.parse(await response.json());
  if (corpo.error) {
    throw new Error(`JSON-RPC ${corpo.error.code}: ${corpo.error.message}`);
  }
  const resultado = ResultadoToolJson.parse(corpo.result);
  const texto = JSON.parse(resultado.content[0].text);
  return { isError: resultado.isError, dados: texto, erro: resultado.isError ? texto : undefined };
}

export async function listarTools(adapter: AdapterMcp, sessionId: string): Promise<string[]> {
  const response = await adapter(requisicao({
    jsonrpc: "2.0",
    id: 3,
    method: "tools/list",
    params: {},
  }, sessionId));
  const corpo = ListaToolsJson.parse((await response.json()).result);
  return corpo.tools.map((tool) => tool.name);
}
