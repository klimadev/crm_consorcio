import { NextRequest } from "next/server";
import { exigirSessao, podeModificarPlanoParcelas, respostaSemPermissao } from "@/lib/permissoes";
import { contextoWebDaSessao } from "@/lib/contexto-operacao";
import { esquemaAtualizarParcela } from "@/lib/validacoes";
import { parseJson, validateBody } from "@/lib/api/route-validation";
import { responderResultado } from "@/lib/api/resultado-operacao";
import { atualizarParcela, excluirParcela } from "@/modules/financeiro/server";

type Params = {
  params: Promise<{ id: string }>;
};

export async function PATCH(request: NextRequest, { params }: Params) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const { id } = await params;
  const body = await parseJson<unknown>(request);
  if (!body.ok) return body.response;
  const validacao = validateBody(esquemaAtualizarParcela, body.data);
  if (!validacao.ok) return validacao.response;
  const contexto = contextoWebDaSessao(auth.sessao, { id: auth.sessao.id_usuario, tipo: "FUNCIONARIO" });
  const resultado = await atualizarParcela(contexto, { id, ...validacao.data });
  return responderResultado(resultado);
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  if (!podeModificarPlanoParcelas(auth.sessao)) return respostaSemPermissao();
  const { id } = await params;
  const contexto = contextoWebDaSessao(auth.sessao, { id: auth.sessao.id_usuario, tipo: "FUNCIONARIO" });
  const resultado = await excluirParcela(contexto, { id });
  return responderResultado(resultado);
}
