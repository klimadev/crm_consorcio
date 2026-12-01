import type { NextRequest } from "next/server";
import { parseJson } from "@/lib/api/route-validation";
import { criarAgente, listarAgentes } from "@/modules/agentes/server";
import { autenticarContextoAgente, responderAgente } from "./contexto";

export async function GET(request: NextRequest) {
  const auth = await autenticarContextoAgente(request);
  if (auth.resposta) return auth.resposta;
  return responderAgente(auth.contexto, await listarAgentes(auth.contexto));
}

export async function POST(request: NextRequest) {
  const auth = await autenticarContextoAgente(request);
  if (auth.resposta) return auth.resposta;
  const body = await parseJson<unknown>(request);
  if (!body.ok) return body.response;
  return responderAgente(auth.contexto, await criarAgente(auth.contexto, body.data), 201);
}
