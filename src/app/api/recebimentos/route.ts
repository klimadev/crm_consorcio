import { NextRequest } from "next/server";
import { validateQuery } from "@/lib/api/route-validation";
import { withPerfis } from "@/lib/api/route-guards";
import { esquemaListarRecebimentos } from "@/lib/validacoes";
import { contextoWebDaSessao } from "@/lib/contexto-operacao";
import { responderResultado } from "@/lib/api/resultado-operacao";
import { obterRecebimentos } from "@/modules/financeiro/server";
export async function GET(request: NextRequest) {
  return withPerfis(request, ["EMPRESA", "ADMINISTRADOR_FINANCEIRO"], async ({ sessao }) => {
    const validacao = validateQuery(
      esquemaListarRecebimentos,
      Object.fromEntries(new URL(request.url).searchParams.entries()),
    );
    if (!validacao.ok) return validacao.response;
    const contexto = contextoWebDaSessao(sessao, { id: sessao.id_usuario, tipo: "FUNCIONARIO" });
    const resultado = await obterRecebimentos(contexto, validacao.data);
    return responderResultado(resultado);
  });
}
