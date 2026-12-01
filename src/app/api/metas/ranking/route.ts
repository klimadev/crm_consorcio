import { NextRequest } from "next/server";
import { exigirSessao } from "@/lib/permissoes";
import { contextoHttp, respostaOperacao } from "@/lib/api/operacao-http";
import { metasOperacoes } from "@/modules/metas/server/operacoes";

export async function GET(request: NextRequest) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const params = request.nextUrl.searchParams;
  return respostaOperacao(await metasOperacoes.ranking.executar(contextoHttp(auth.sessao), {
    mes_referencia: params.get("mes_referencia") ?? undefined,
    id_equipe: params.get("id_equipe") ?? undefined,
  }));
}
