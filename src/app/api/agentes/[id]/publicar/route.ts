import type { NextRequest } from "next/server";
import { publicarAgente } from "@/modules/agentes/server";
import { autenticarContextoAgente, responderAgente } from "../../contexto";

type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  const auth = await autenticarContextoAgente(request);
  if (auth.resposta) return auth.resposta;
  return responderAgente(auth.contexto, await publicarAgente(auth.contexto, (await params).id));
}
