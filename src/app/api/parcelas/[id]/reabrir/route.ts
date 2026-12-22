import { NextRequest } from "next/server";
import { exigirSessao, podeModificarPlanoParcelas, respostaSemPermissao } from "@/lib/permissoes";
import { contextoWebDaSessao } from "@/lib/contexto-operacao";
import { esquemaReabrirParcela } from "@/lib/validacoes";
import { parseJson, validateBody } from "@/lib/api/route-validation";
import { responderResultado } from "@/lib/api/resultado-operacao";
import { reabrirParcela } from "@/modules/financeiro/server";

type Params = {
  params: Promise<{ id: string }>;
};

export async function PATCH(request: NextRequest, { params }: Params) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  if (!podeModificarPlanoParcelas(auth.sessao)) return respostaSemPermissao();
  const { id } = await params;
  const body = await parseJson<unknown>(request);
  if (!body.ok) return body.response;
  const validacao = validateBody(esquemaReabrirParcela, body.data);
  if (!validacao.ok) return validacao.response;
  const contexto = contextoWebDaSessao(auth.sessao, { id: auth.sessao.id_usuario, tipo: "FUNCIONARIO" });
  const resultado = await reabrirParcela(contexto, { id });
  return responderResultado(resultado);
}
