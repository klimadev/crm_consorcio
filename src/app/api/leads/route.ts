import { NextRequest } from "next/server";
import { exigirSessao } from "@/lib/permissoes";
import { parseJson } from "@/lib/api/route-validation";
import { leadsOperacoes } from "@/modules/leads/server/operacoes";
import { contextoWebLeads } from "@/modules/leads/server/http";
import { responderResultado } from "@/lib/api/resultado-operacao";


export async function GET(request: NextRequest) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  return responderResultado(await leadsOperacoes.listar.executar(contextoWebLeads(auth.sessao), {}));
}

export async function POST(request: NextRequest) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const body = await parseJson<unknown>(request);
  if (!body.ok) return body.response;
  return responderResultado(
    await leadsOperacoes.criar.executar(contextoWebLeads(auth.sessao), body.data),
  );
}
