import type { NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { criarAdapterMcp } from "@/lib/mcp/adapter";
import { resolverChaveApi } from "@/lib/mcp/chaves-api";
import { resolverAgenteMcp, listarAgentesMcp } from "@/lib/mcp/agentes";
import { consumirRateLimitMcp } from "@/lib/mcp/rate-limit";
import {
  executarMutacaoAuditada,
  registrarAuditoriaMcp,
} from "@/lib/mcp/auditoria";
import {
  consumirAprovacaoMcp,
  solicitarAprovacaoMcp,
} from "@/lib/mcp/aprovacao";
import { executarComIdempotenciaMcp } from "@/lib/mcp/idempotencia";
import { lerRecursoTemporarioMcp } from "@/lib/mcp/recursos-temporarios";
import { REGISTRO_MCP } from "@/lib/mcp/registro-completo";

export const runtime = "nodejs";

const adapter = criarAdapterMcp<Prisma.TransactionClient>({
  registro: REGISTRO_MCP,
  resolverChave: (bearer, correlationId) => resolverChaveApi(bearer, { correlationId }),
  resolverAgente: resolverAgenteMcp,
  listarAgentes: listarAgentesMcp,
  rateLimit: { consumir: consumirRateLimitMcp },
  auditoria: {
    registrar: registrarAuditoriaMcp,
    executarMutacao: executarMutacaoAuditada,
  },
  aprovacao: {
    solicitar: solicitarAprovacaoMcp,
    consumir: consumirAprovacaoMcp,
  },
  idempotencia: { executar: executarComIdempotenciaMcp },
  lerRecursoTemporario: lerRecursoTemporarioMcp,
});

export async function GET(request: NextRequest) {
  return adapter(request);
}

export async function POST(request: NextRequest) {
  return adapter(request);
}

export async function DELETE(request: NextRequest) {
  return adapter(request);
}
