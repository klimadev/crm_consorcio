import { NextResponse, type NextRequest } from "next/server";
import { parseJson } from "@/lib/api/route-validation";
import { testarAgenteRegistrado } from "@/modules/agentes/server";
import { autenticarContextoAgente, responderAgente } from "../../contexto";

type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  const auth = await autenticarContextoAgente(request);
  if (auth.resposta) return auth.resposta;
  const body = await parseJson<unknown>(request);
  if (!body.ok) return body.response;
  const resultado = await testarAgenteRegistrado(auth.contexto, (await params).id, body.data);
  if (!resultado) {
    return NextResponse.json({
      erro: "O registry MCP ainda não está disponível para teste de agentes.",
      codigo: "REGISTRO_MCP_INDISPONIVEL",
      correlation_id: auth.contexto.correlation_id,
    }, { status: 503 });
  }
  return responderAgente(auth.contexto, resultado);
}
