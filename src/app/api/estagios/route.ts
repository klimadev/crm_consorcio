import { NextRequest } from "next/server";
import { exigirSessao } from "@/lib/permissoes";
import { leadsOperacoes } from "@/modules/leads/server/operacoes";
import { contextoWebLeads } from "@/modules/leads/server/http";
import { responderResultado } from "@/lib/api/resultado-operacao";

export async function GET(request: NextRequest) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  return responderResultado(await leadsOperacoes.listarEstagios.executar(contextoWebLeads(auth.sessao), {}));
}
