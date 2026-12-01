import { NextRequest } from "next/server";
import { withSessao } from "@/lib/api/route-guards";
import { contextoHttp, respostaOperacao } from "@/lib/api/operacao-http";
import { pendenciasOperacoes } from "@/modules/pendencias/server/operacoes";

export async function GET(request: NextRequest, { params }: { params: Promise<{ leadId: string }> }) {
  return withSessao(request, async ({ sessao }) =>
    respostaOperacao(await pendenciasOperacoes.listarPorLead.executar(contextoHttp(sessao), { leadId: (await params).leadId })),
  );
}
