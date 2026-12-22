import { NextRequest } from "next/server";
import { exigirSessao, podeModificarPlanoParcelas, respostaSemPermissao } from "@/lib/permissoes";
import { contextoWebDaSessao } from "@/lib/contexto-operacao";
import { esquemaGerarParcelas } from "@/lib/validacoes";
import { badRequest } from "@/lib/api/http";
import { parseJson, validateBody } from "@/lib/api/route-validation";
import { responderResultado } from "@/lib/api/resultado-operacao";
import { excluirPlanoParcelas, gerarPlanoParcelas, listarParcelas } from "@/modules/financeiro/server";

export async function GET(request: NextRequest) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const contexto = contextoWebDaSessao(auth.sessao, { id: auth.sessao.id_usuario, tipo: "FUNCIONARIO" });
  const resultado = await listarParcelas(contexto, Object.fromEntries(new URL(request.url).searchParams.entries()));
  return responderResultado(resultado);
}

export async function DELETE(request: NextRequest) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  if (!podeModificarPlanoParcelas(auth.sessao)) return respostaSemPermissao();
  const { searchParams } = new URL(request.url);
  const idLead = searchParams.get("id_lead")?.trim();
  if (!idLead) return badRequest("ID do lead é obrigatório.");
  const contexto = contextoWebDaSessao(auth.sessao, { id: auth.sessao.id_usuario, tipo: "FUNCIONARIO" });
  const resultado = await excluirPlanoParcelas(contexto, { id_lead: idLead, forcar: searchParams.get("forcar") === "true" });
  return responderResultado(resultado);
}

export async function POST(request: NextRequest) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  if (!podeModificarPlanoParcelas(auth.sessao)) return respostaSemPermissao();
  const body = await parseJson<unknown>(request);
  if (!body.ok) return body.response;
  const validacao = validateBody(esquemaGerarParcelas, body.data);
  if (!validacao.ok) return validacao.response;
  const contexto = contextoWebDaSessao(auth.sessao, { id: auth.sessao.id_usuario, tipo: "FUNCIONARIO" });
  const resultado = await gerarPlanoParcelas(contexto, validacao.data);
  return responderResultado(resultado, 201);
}
