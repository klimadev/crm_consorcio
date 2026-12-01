import { NextRequest } from "next/server";
import { exigirSessao } from "@/lib/permissoes";
import { contextoHttp, respostaOperacao } from "@/lib/api/operacao-http";
import { metasOperacoes } from "@/modules/metas/server/operacoes";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  return respostaOperacao(await metasOperacoes.progresso.executar(contextoHttp(auth.sessao), { id: (await params).id }));
}
