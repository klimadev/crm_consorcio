import { describe, expect, it } from "vitest";
import { metadadosPaginacao, normalizarPaginacao, paginacaoSolicitada, paginarItens } from "./paginacao";

describe("paginacao MCP", () => {
  it("sem pagina/limite não pagina (compatível com loaders web)", () => {
    expect(paginacaoSolicitada({})).toBeNull();
    expect(paginacaoSolicitada({ busca: "x" })).toBeNull();
    expect(paginacaoSolicitada(undefined)).toBeNull();
  });

  it("pagina/limite explícitos normalizam e limitam", () => {
    expect(paginacaoSolicitada({ pagina: 2, limite: 5 })).toEqual({ pagina: 2, limite: 5 });
    expect(normalizarPaginacao({ pagina: 0, limite: 999 })).toEqual({ pagina: 1, limite: 100 });
    expect(paginacaoSolicitada({ por_pagina: 7 })).toEqual({ pagina: 1, limite: 7 });
  });

  it("paginarItens devolve fatia correta com total/total_paginas/tem_mais", () => {
    const itens = Array.from({ length: 25 }, (_, i) => i + 1);
    expect(paginarItens(itens, { pagina: 2, limite: 10 })).toEqual({
      itens: [11,12,13,14,15,16,17,18,19,20], total: 25, pagina: 2, limite: 10, total_paginas: 3, tem_mais: true,
    });
    expect(paginarItens(itens, { pagina: 3, limite: 10 }).tem_mais).toBe(false);
    expect(metadadosPaginacao({ pagina: 3, limite: 10 }, 25)).toEqual({ total: 25, pagina: 3, limite: 10, total_paginas: 3, tem_mais: false });
  });
});
