import { NextRequest } from "next/server";
import { exigirSessao } from "@/lib/permissoes";
import { contextoHttp, respostaOperacao } from "@/lib/api/operacao-http";
import { parseJson } from "@/lib/api/route-validation";
import { metasOperacoes } from "@/modules/metas/server/operacoes";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, { params }: Params) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const body = await parseJson<unknown>(request);
  if (!body.ok) return body.response;
  const entrada = typeof body.data === "object" && body.data !== null ? { ...body.data, id: (await params).id } : body.data;
  return respostaOperacao(await metasOperacoes.atualizar.executar(contextoHttp(auth.sessao), entrada));
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  return respostaOperacao(await metasOperacoes.desativar.executar(contextoHttp(auth.sessao), { id: (await params).id }));
}
