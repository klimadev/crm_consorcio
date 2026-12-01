import { NextRequest } from "next/server";
import { exigirSessao } from "@/lib/permissoes";
import { contextoHttp, respostaOperacao } from "@/lib/api/operacao-http";
import { badRequest } from "@/lib/api/http";
import { equipeOperacoes } from "@/modules/equipe/server/operacoes";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  let body: unknown;
  try { body = await request.json(); } catch { return badRequest("JSON inválido."); }
  const entrada = typeof body === "object" && body !== null ? { ...body, id: (await params).id } : body;
  return respostaOperacao(await equipeOperacoes.inativar.executar(contextoHttp(auth.sessao), entrada));
}
