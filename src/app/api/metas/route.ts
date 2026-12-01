import { NextRequest } from "next/server";
import { exigirSessao } from "@/lib/permissoes";
import { contextoHttp, respostaOperacao } from "@/lib/api/operacao-http";
import { parseJson } from "@/lib/api/route-validation";
import { metasOperacoes } from "@/modules/metas/server/operacoes";

export async function GET(request: NextRequest) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const params = request.nextUrl.searchParams;
  const resultado = await metasOperacoes.listar.executar(contextoHttp(auth.sessao), {
    id_equipe: params.get("id_equipe") ?? undefined,
    mes_referencia: params.get("mes_referencia") ?? undefined,
    ativo: params.get("ativo") ?? undefined,
  });
  return respostaOperacao(resultado);
}

export async function POST(request: NextRequest) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const body = await parseJson<unknown>(request);
  if (!body.ok) return body.response;
  return respostaOperacao(await metasOperacoes.criar.executar(contextoHttp(auth.sessao), body.data), 201);
}
