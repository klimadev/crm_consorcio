import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { limparRetencaoMcp } from "@/lib/mcp/auditoria";

/** Endpoint para o agendador diário; cada chamada limita o trabalho a 1.000 IDs/modelo. */
export async function POST(request: NextRequest) {
  const recebido = request.headers.get("x-internal-token")?.trim();
  const esperado = process.env.INTERNAL_AUTOMATION_TOKEN?.trim();
  const autorizado = Boolean(
    recebido &&
      esperado &&
      Buffer.byteLength(recebido) === Buffer.byteLength(esperado) &&
      timingSafeEqual(Buffer.from(recebido), Buffer.from(esperado)),
  );
  if (!autorizado) {
    return NextResponse.json({ erro: "Não autorizado.", codigo: "NAO_AUTENTICADO" }, { status: 401 });
  }
  const resultado = await limparRetencaoMcp();
  return NextResponse.json({ ok: true, ...resultado });
}
