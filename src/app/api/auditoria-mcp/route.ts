import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { exigirSessao } from "@/lib/permissoes";
import { contextoWebAtual } from "@/lib/mcp/identidade";
import { listarHistoricoMcp } from "@/lib/mcp/historico";
import { respostaErroMcp } from "@/lib/mcp/http";

function dataOpcional(fimDeDia = false) {
  return z.union([z.string().datetime(), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)])
    .transform((valor) => new Date(
      valor.length === 10
        ? `${valor}T${fimDeDia ? "23:59:59.999" : "00:00:00.000"}Z`
        : valor,
    ))
    .optional();
}
const esquemaFiltro = z.object({
  escopo: z.literal("empresa").optional(),
  agente_id: z.string().optional(),
  tool: z.string().optional(),
  resultado: z.string().optional(),
  de: dataOpcional(),
  ate: dataOpcional(true),
  pagina: z.coerce.number().int().positive().optional(),
  limite: z.coerce.number().int().positive().max(100).optional(),
}).strict();

export async function GET(request: NextRequest) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const validacao = esquemaFiltro.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!validacao.success) {
    return NextResponse.json({ erro: "Filtros inválidos.", codigo: "VALIDACAO" }, { status: 400 });
  }
  try {
    const contexto = await contextoWebAtual(auth.sessao);
    if (!contexto) {
      return NextResponse.json({ erro: "Não autenticado.", codigo: "NAO_AUTENTICADO" }, { status: 401 });
    }
    const { agente_id, limite, ...filtros } = validacao.data;
    const resultado = await listarHistoricoMcp(contexto, {
      ...filtros,
      agenteId: agente_id,
      porPagina: limite,
      escopo: filtros.escopo ?? (contexto.perfil === "EMPRESA" ? "empresa" : undefined),
    });
    return NextResponse.json(resultado);
  } catch (erro) {
    return respostaErroMcp(erro);
  }
}
