import { z } from "zod";
import type { CodigoErroOperacao, ResultadoOperacao } from "@/lib/dominio";
import { mensagemErroValidacao } from "@/lib/validacoes";

export const esquemaIdLead = z.object({
  id: z.string().trim().min(1, "Lead obrigatorio."),
});

export function sucesso<T>(dados: T): ResultadoOperacao<T> {
  return { ok: true, dados };
}

export function falha<T = never>(
  codigo: CodigoErroOperacao,
  erro: string,
): ResultadoOperacao<T> {
  return { ok: false, codigo, erro };
}

export function validarEntrada<T>(
  schema: z.ZodType<T>,
  entrada: unknown,
): ResultadoOperacao<T> {
  const validacao = schema.safeParse(entrada);
  return validacao.success
    ? sucesso(validacao.data)
    : falha("VALIDACAO", mensagemErroValidacao(validacao.error));
}

export async function comErroInterno<T>(
  mensagem: string,
  operacao: () => Promise<ResultadoOperacao<T>>,
): Promise<ResultadoOperacao<T>> {
  try {
    return await operacao();
  } catch (erro) {
    console.error(mensagem, erro);
    return falha("ERRO_INTERNO", mensagem);
  }
}
