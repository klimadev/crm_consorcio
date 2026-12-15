import { z } from "zod/v4";

/** Contrato único de paginação das tools de listagem do MCP/Lab Chat. */
export const PAGINACAO_PADRAO = 20;
export const PAGINACAO_MAXIMA = 100;

export const esquemaPaginacaoMcp = z.object({
  pagina: z.coerce.number().int().min(1).default(1).describe("Página solicitada (a partir de 1)."),
  limite: z.coerce.number().int().min(1).max(PAGINACAO_MAXIMA).default(PAGINACAO_PADRAO).describe("Itens por página, até 100."),
});

export type PaginacaoMcp = { pagina: number; limite: number };

export function normalizarPaginacao(entrada: unknown): PaginacaoMcp {
  const args = entrada && typeof entrada === "object" ? entrada as Record<string, unknown> : {};
  const paginaBruta = Number(args.pagina ?? 1);
  const limiteBruto = Number(args.limite ?? args.por_pagina ?? PAGINACAO_PADRAO);
  return {
    pagina: Number.isFinite(paginaBruta) ? Math.max(1, Math.floor(paginaBruta)) : 1,
    limite: Number.isFinite(limiteBruto)
      ? Math.min(Math.max(1, Math.floor(limiteBruto)), PAGINACAO_MAXIMA)
      : PAGINACAO_PADRAO,
  };
}

/** Páginação é opt-in: loaders web que não pedem pagina/limite recebem a lista completa como antes. */
export function paginacaoSolicitada(entrada: unknown): PaginacaoMcp | null {
  const args = entrada && typeof entrada === "object" ? entrada as Record<string, unknown> : {};
  if (!("pagina" in args) && !("limite" in args) && !("por_pagina" in args)) return null;
  return normalizarPaginacao(args);
}

export function parametrosPaginacao(paginacao: PaginacaoMcp) {
  return { skip: (paginacao.pagina - 1) * paginacao.limite, take: paginacao.limite };
}

export function paginarItens<T>(itens: readonly T[], { pagina, limite }: PaginacaoMcp) {
  const total = itens.length;
  const inicio = (pagina - 1) * limite;
  const paginaItens = itens.slice(inicio, inicio + limite);
  return {
    itens: paginaItens,
    total,
    pagina,
    limite,
    total_paginas: Math.max(1, Math.ceil(total / limite)),
    tem_mais: inicio + paginaItens.length < total,
  };
}

export function metadadosPaginacao({ pagina, limite }: PaginacaoMcp, total: number) {
  return {
    total,
    pagina,
    limite,
    total_paginas: Math.max(1, Math.ceil(total / limite)),
    tem_mais: pagina * limite < total,
  };
}
