import { NextResponse } from "next/server";
import { ErroChaveApi } from "@/lib/mcp/chaves-api";
import { ErroPersistenciaMcp } from "@/lib/mcp/erros";
import type { ResultadoRateLimit } from "@/lib/mcp/rate-limit";

export function respostaErroMcp(erro: unknown) {
  if (erro instanceof ErroChaveApi || erro instanceof ErroPersistenciaMcp) {
    return NextResponse.json(
      { erro: erro.message, codigo: erro.codigo },
      { status: erro.status },
    );
  }
  return NextResponse.json(
    { erro: "Erro interno.", codigo: "ERRO_INTERNO" },
    { status: 500 },
  );
}

export function respostaRateLimitExcedido(resultado: ResultadoRateLimit) {
  return NextResponse.json(
    { erro: "Limite de requisições excedido.", codigo: "RATE_LIMIT_EXCEDIDO" },
    {
      status: 429,
      headers: { "Retry-After": String(resultado.retryAfterSegundos) },
    },
  );
}
