import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { exigirSessao } from "@/lib/permissoes";
import { contextoWebAtual } from "@/lib/mcp/identidade";
import { decidirSolicitacaoAprovacao } from "@/lib/mcp/aprovacao";
import { respostaErroMcp } from "@/lib/mcp/http";

export async function POST(
  request: NextRequest,
  rota: { params: Promise<{ id: string }> },
) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const payload = await request.json().catch(() => null);
  const validacao = z.object({ acao: z.enum(["APROVAR", "REJEITAR"]) }).strict().safeParse(payload);
  if (!validacao.success) {
    return NextResponse.json({ erro: "Payload inválido.", codigo: "VALIDACAO" }, { status: 400 });
  }
  try {
    const contexto = await contextoWebAtual(auth.sessao);
    if (!contexto) {
      return NextResponse.json({ erro: "Não autenticado.", codigo: "NAO_AUTENTICADO" }, { status: 401 });
    }
    const resultado = await decidirSolicitacaoAprovacao(
      contexto,
      (await rota.params).id,
      validacao.data.acao,
    );
    return NextResponse.json(resultado);
  } catch (erro) {
    return respostaErroMcp(erro);
  }
}
