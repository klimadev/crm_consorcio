import { NextRequest } from "next/server";
import { exigirSessao } from "@/lib/permissoes";
import { contextoHttp, respostaOperacao } from "@/lib/api/operacao-http";
import { parseJson } from "@/lib/api/route-validation";
import { produtosOperacoes } from "@/modules/produtos/server/operacoes";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  return respostaOperacao(await produtosOperacoes.obter.executar(contextoHttp(auth.sessao), { id: (await params).id }));
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const body = await parseJson<unknown>(request);
  if (!body.ok) return body.response;
  const entrada = typeof body.data === "object" && body.data !== null ? { ...body.data, id: (await params).id } : body.data;
  return respostaOperacao(await produtosOperacoes.atualizar.executar(contextoHttp(auth.sessao), entrada));
}
