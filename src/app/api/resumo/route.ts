import { NextRequest } from "next/server";
import { exigirSessao } from "@/lib/permissoes";
import { contextoHttp, respostaOperacao } from "@/lib/api/operacao-http";
import { resumoOperacoes } from "@/modules/resumo/server/operacoes";

export async function GET(request: NextRequest) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const periodo = new URL(request.url).searchParams.get("periodo");
  return respostaOperacao(await resumoOperacoes.resumo.executar(contextoHttp(auth.sessao), {
    periodo: periodo === "mensal" || periodo === "semanal" || periodo === "todo" ? periodo : undefined,
  }));
}
