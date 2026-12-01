import { NextRequest } from "next/server";
import { exigirSessao } from "@/lib/permissoes";
import { contextoHttp, respostaOperacao } from "@/lib/api/operacao-http";
import { parseJson } from "@/lib/api/route-validation";
import { equipeOperacoes } from "@/modules/equipe/server/operacoes";

export async function GET(request: NextRequest) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const params = request.nextUrl.searchParams;
  return respostaOperacao(await equipeOperacoes.listar.executar(contextoHttp(auth.sessao), {
    busca: params.get("busca") ?? undefined,
    status: (params.get("status") ?? "TODOS").toUpperCase(),
    cargo: (params.get("cargo") ?? "TODOS").toUpperCase(),
    id_pdv: params.get("id_pdv") ?? undefined,
    ordenar_por: params.get("ordenar_por") ?? undefined,
    direcao: params.get("direcao") ?? undefined,
    pagina: params.get("pagina") ?? undefined,
    por_pagina: params.get("por_pagina") ?? undefined,
  }));
}

export async function POST(request: NextRequest) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const body = await parseJson<unknown>(request);
  if (!body.ok) return body.response;
  return respostaOperacao(await equipeOperacoes.criar.executar(contextoHttp(auth.sessao), body.data));
}

export async function PATCH(request: NextRequest) {
  const auth = await exigirSessao(request);
  if (auth.erro) return auth.erro;
  const body = await parseJson<unknown>(request);
  if (!body.ok) return body.response;
  return respostaOperacao(await equipeOperacoes.lote.executar(contextoHttp(auth.sessao), body.data));
}
