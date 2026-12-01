import { NextRequest } from "next/server";
import { withSessao, withPerfis } from "@/lib/api/route-guards";
import { contextoHttp, respostaOperacao } from "@/lib/api/operacao-http";
import { pendenciasOperacoes } from "@/modules/pendencias/server/operacoes";

export async function GET(request: NextRequest) {
  return withSessao(request, async ({ sessao }) =>
    respostaOperacao(await pendenciasOperacoes.listar.executar(contextoHttp(sessao), {})),
  );
}

export async function POST(request: NextRequest) {
  return withPerfis(request, ["EMPRESA"], async ({ sessao }) =>
    respostaOperacao(await pendenciasOperacoes.recalcular.executar(contextoHttp(sessao), {})),
  );
}
