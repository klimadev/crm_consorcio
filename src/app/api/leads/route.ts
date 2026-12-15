import { NextRequest } from "next/server";
import { exigirSessao } from "@/lib/permissoes";
import { parseJson } from "@/lib/api/route-validation";
import { leadsOperacoes } from "@/modules/leads/server/operacoes";
import { contextoWebLeads } from "@/modules/leads/server/http";
import { responderResultado } from "@/lib/api/resultado-operacao";


export async function GET(request: NextRequest) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const params = new URL(request.url).searchParams;
  const entrada: Record<string, string> = {};
  for (const campo of ["todos", "pagina", "limite", "dias_parados_minimo", "periodo", "data_inicial", "data_final", "busca", "id_funcionario", "id_pdv", "id_estagio", "tipo_estagio"] as const) {
    const valor = params.get(campo);
    if (valor !== null) entrada[campo] = valor;
  }
  return responderResultado(await leadsOperacoes.listar.executar(contextoWebLeads(auth.sessao), entrada));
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
