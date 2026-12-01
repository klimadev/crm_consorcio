import { NextRequest } from "next/server";
import { exigirSessao } from "@/lib/permissoes";
import { contextoHttp, respostaOperacao } from "@/lib/api/operacao-http";
import { parseJson } from "@/lib/api/route-validation";
import { pdvsOperacoes } from "@/modules/pdvs/server/operacoes";

export async function GET(request: NextRequest) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  return respostaOperacao(await pdvsOperacoes.listar.executar(contextoHttp(auth.sessao), {}));
}

export async function POST(request: NextRequest) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const body = await parseJson<unknown>(request);
  if (!body.ok) return body.response;
  return respostaOperacao(await pdvsOperacoes.criar.executar(contextoHttp(auth.sessao), body.data));
}
