import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { exigirSessao } from "@/lib/permissoes";
import { renomearChaveApi, revogarChaveApi } from "@/lib/mcp/chaves-api";
import { respostaErroMcp } from "@/lib/mcp/http";

type ContextoRota = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, contexto: ContextoRota) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const payload = await request.json().catch(() => null);
  const validacao = z.object({ nome: z.string().trim().min(1).max(80) }).strict().safeParse(payload);
  if (!validacao.success) {
    return NextResponse.json({ erro: "Payload inválido.", codigo: "VALIDACAO" }, { status: 400 });
  }
  try {
    const chave = await renomearChaveApi(auth.sessao, (await contexto.params).id, validacao.data.nome);
    return NextResponse.json({ chave });
  } catch (erro) {
    return respostaErroMcp(erro);
  }
}

export async function DELETE(request: NextRequest, contexto: ContextoRota) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  try {
    const resultado = await revogarChaveApi(auth.sessao, (await contexto.params).id);
    return NextResponse.json(resultado);
  } catch (erro) {
    return respostaErroMcp(erro);
  }
}
