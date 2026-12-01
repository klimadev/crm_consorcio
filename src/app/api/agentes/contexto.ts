import { NextResponse, type NextRequest } from "next/server";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import { contextoWebAtual } from "@/lib/mcp/identidade";
import { exigirSessao } from "@/lib/permissoes";

const STATUS_ERRO = {
  NAO_ENCONTRADO: 404,
  SEM_PERMISSAO: 403,
  VALIDACAO: 400,
  CONFLITO: 409,
  APROVACAO_NECESSARIA: 409,
  ERRO_INTERNO: 500,
} as const;

export async function autenticarContextoAgente(request: NextRequest): Promise<
  { contexto: ContextoOperacao; resposta?: never } |
  { contexto?: never; resposta: NextResponse }
> {
  const auth = await exigirSessao(request);
  if (auth.erro) return { resposta: auth.erro };
  const contexto = await contextoWebAtual(auth.sessao);
  if (!contexto) {
    return {
      resposta: NextResponse.json(
        { erro: "Sessão inválida ou titular inativo.", codigo: "NAO_AUTENTICADO" },
        { status: 401 },
      ),
    };
  }
  return { contexto };
}

export function responderAgente<T>(
  contexto: ContextoOperacao,
  resultado: ResultadoOperacao<T>,
  statusSucesso = 200,
) {
  if (resultado.ok) return NextResponse.json(resultado.dados, { status: statusSucesso });
  return NextResponse.json({
    erro: resultado.erro,
    codigo: resultado.codigo,
    correlation_id: contexto.correlation_id,
    ...resultado.detalhes,
  }, { status: STATUS_ERRO[resultado.codigo] });
}
