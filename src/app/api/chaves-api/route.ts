import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { exigirSessao } from "@/lib/permissoes";
import { criarChaveApi, listarChavesApi } from "@/lib/mcp/chaves-api";
import { respostaErroMcp } from "@/lib/mcp/http";

const esquemaCriacao = z.object({
  nome: z.string().trim().min(1).max(80),
  expira_em: z.string().datetime().transform((valor) => new Date(valor)).nullish(),
  agente_padrao_id: z.string().uuid().nullish(),
  id_titular: z.string().optional(),
  tipo_titular: z.enum(["FUNCIONARIO", "CONTA_EMPRESA"]).optional(),
}).strict();

export async function GET(request: NextRequest) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  try {
    const searchParams = new URL(request.url).searchParams;
    const escopo = searchParams.get("escopo") ?? undefined;
    if (escopo !== undefined && escopo !== "empresa") {
      return NextResponse.json({ erro: "Escopo inválido.", codigo: "VALIDACAO" }, { status: 400 });
    }
    const chaves = await listarChavesApi(auth.sessao, {
      escopo,
      id_titular: searchParams.get("id_titular") ?? undefined,
    });
    return NextResponse.json({ chaves });
  } catch (erro) {
    return respostaErroMcp(erro);
  }
}

export async function POST(request: NextRequest) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const payload = await request.json().catch(() => null);
  const validacao = esquemaCriacao.safeParse(payload);
  if (!validacao.success) {
    return NextResponse.json({ erro: "Payload inválido.", codigo: "VALIDACAO" }, { status: 400 });
  }
  try {
    const resultado = await criarChaveApi(auth.sessao, validacao.data);
    return NextResponse.json(resultado, { status: 201 });
  } catch (erro) {
    return respostaErroMcp(erro);
  }
}
