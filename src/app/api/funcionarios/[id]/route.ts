import { NextRequest } from "next/server";
import { exigirSessao } from "@/lib/permissoes";
import { contextoHttp, respostaOperacao } from "@/lib/api/operacao-http";
import { parseJson } from "@/lib/api/route-validation";
import { equipeOperacoes } from "@/modules/equipe/server/operacoes";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const body = await parseJson<unknown>(request);
  if (!body.ok) return body.response;
  const entrada = typeof body.data === "object" && body.data !== null ? { ...body.data, id: (await params).id } : body.data;
  return respostaOperacao(await equipeOperacoes.atualizar.executar(contextoHttp(auth.sessao), entrada));
}
