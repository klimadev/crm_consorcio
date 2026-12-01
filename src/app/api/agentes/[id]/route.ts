import type { NextRequest } from "next/server";
import { parseJson } from "@/lib/api/route-validation";
import {
  atualizarAgente,
  excluirAgente,
  obterAgente,
} from "@/modules/agentes/server";
import { autenticarContextoAgente, responderAgente } from "../contexto";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  const auth = await autenticarContextoAgente(request);
  if (auth.resposta) return auth.resposta;
  return responderAgente(auth.contexto, await obterAgente(auth.contexto, (await params).id));
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const auth = await autenticarContextoAgente(request);
  if (auth.resposta) return auth.resposta;
  const body = await parseJson<unknown>(request);
  if (!body.ok) return body.response;
  return responderAgente(
    auth.contexto,
    await atualizarAgente(auth.contexto, (await params).id, body.data),
  );
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const auth = await autenticarContextoAgente(request);
  if (auth.resposta) return auth.resposta;
  return responderAgente(auth.contexto, await excluirAgente(auth.contexto, (await params).id));
}
