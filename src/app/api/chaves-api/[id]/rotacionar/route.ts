import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { exigirSessao } from "@/lib/permissoes";
import { rotacionarChaveApi } from "@/lib/mcp/chaves-api";
import { respostaErroMcp } from "@/lib/mcp/http";

export async function POST(
  request: NextRequest,
  contexto: { params: Promise<{ id: string }> },
) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  try {
    const resultado = await rotacionarChaveApi(auth.sessao, (await contexto.params).id);
    return NextResponse.json(resultado, { status: 201 });
  } catch (erro) {
    return respostaErroMcp(erro);
  }
}
