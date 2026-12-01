import { NextResponse } from "next/server";
import type { ResultadoOperacao } from "@/lib/dominio";

const STATUS_ERRO = {
  NAO_ENCONTRADO: 404,
  SEM_PERMISSAO: 403,
  VALIDACAO: 400,
  CONFLITO: 409,
  APROVACAO_NECESSARIA: 409,
  ERRO_INTERNO: 500,
} as const;

export function responderResultado<T>(resultado: ResultadoOperacao<T>, statusSucesso = 200) {
  return resultado.ok
    ? NextResponse.json(resultado.dados, { status: statusSucesso })
    : NextResponse.json({ erro: resultado.erro }, { status: STATUS_ERRO[resultado.codigo] });
}
