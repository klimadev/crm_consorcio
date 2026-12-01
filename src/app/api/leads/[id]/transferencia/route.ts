import { NextRequest } from "next/server";
import { exigirSessao } from "@/lib/permissoes";
import { parseJson } from "@/lib/api/route-validation";
import { leadsOperacoes } from "@/modules/leads/server/operacoes";
import { contextoWebLeads, entradaComParametros } from "@/modules/leads/server/http";
import { responderResultado } from "@/lib/api/resultado-operacao";

type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const { id } = await params;
  const body = await parseJson<unknown>(request);
  if (!body.ok) return body.response;
  const entrada = entradaComParametros(body.data, { id });
  return responderResultado(
    await leadsOperacoes.criarTransferencia.executar(contextoWebLeads(auth.sessao), entrada),
    201,
  );
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const { id } = await params;
  const body = await parseJson<unknown>(request);
  if (!body.ok) return body.response;
  const entrada = entradaComParametros(body.data, { id });
  return responderResultado(
    await leadsOperacoes.responderTransferencia.executar(contextoWebLeads(auth.sessao), entrada),
  );
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const { id } = await params;
  return responderResultado(
    await leadsOperacoes.cancelarTransferencia.executar(contextoWebLeads(auth.sessao), { id }),
  );
}
