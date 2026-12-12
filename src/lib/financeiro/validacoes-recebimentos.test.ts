import { describe, expect, it } from "vitest";

import { esquemaGerarParcelas, esquemaListarRecebimentos } from "@/lib/validacoes";

describe("esquemaGerarParcelas (sem limite P12)", () => {
  it("aceita quantidade_parcelas = 12", () => {
    const resultado = esquemaGerarParcelas.safeParse({
      id_lead: "lead-1",
      valor_parcela: 100,
      quantidade_parcelas: 12,
      data_primeiro_vencimento: "2026-12-01",
    });
    expect(resultado.success).toBe(true);
  });

  it("aceita quantidade_parcelas = 60 (plano longo)", () => {
    const resultado = esquemaGerarParcelas.safeParse({
      id_lead: "lead-1",
      valor_parcela: 100,
      quantidade_parcelas: 60,
      data_primeiro_vencimento: "2026-12-01",
    });
    expect(resultado.success).toBe(true);
  });

  it("rejeita quantidade_parcelas = 121 (acima do max 120)", () => {
    const resultado = esquemaGerarParcelas.safeParse({
      id_lead: "lead-1",
      valor_parcela: 100,
      quantidade_parcelas: 121,
      data_primeiro_vencimento: "2026-12-01",
    });
    expect(resultado.success).toBe(false);
    if (resultado.success) throw new Error("resultado deveria ter falhado");
    expect(resultado.error.issues.some((i) => i.path.includes("quantidade_parcelas"))).toBe(true);
  });
});

describe("esquemaListarRecebimentos (novos filtros de cobranca)", () => {
  const base = {
    busca: "João",
    data_inicial: "2026-10-01",
    data_final: "2026-10-31",
    id_pdv: "pdv-1",
    id_funcionario: "func-1",
  };

  it("aceita aba, mes_referencia, aging, pagina e por_pagina", () => {
    const resultado = esquemaListarRecebimentos.safeParse({
      ...base,
      aba: "em_atraso",
      mes_referencia: "2026-10",
      aging: "1_30",
      pagina: 2,
      por_pagina: 25,
    });
    expect(resultado.success).toBe(true);
  });

  it("aceita apenas campos antigos (sem aba) para compatibilidade", () => {
    const resultado = esquemaListarRecebimentos.safeParse(base);
    expect(resultado.success).toBe(true);
  });

  it("rejeita aging fora de em_atraso (valores validos apenas)", () => {
    const resultado = esquemaListarRecebimentos.safeParse({ ...base, aging: "2_4" });
    expect(resultado.success).toBe(false);
  });

  it("limita por_pagina a 100", () => {
    const resultado = esquemaListarRecebimentos.safeParse({ ...base, por_pagina: 200 });
    expect(resultado.success).toBe(false);
  });

  it("rejeita mes_referencia com mes invalido (00 ou 13)", () => {
    const resultado = esquemaListarRecebimentos.safeParse({ ...base, mes_referencia: "2026-13" });
    expect(resultado.success).toBe(false);
  });

  it("aceita mes_referencia com mes valido 01 e 12", () => {
    const resultado = esquemaListarRecebimentos.safeParse({ ...base, mes_referencia: "2026-12" });
    expect(resultado.success).toBe(true);
  });

  it("aceita numero_parcela e dia_vencimento", () => {
    const resultado = esquemaListarRecebimentos.safeParse({ ...base, numero_parcela: 2, dia_vencimento: 15 });
    expect(resultado.success).toBe(true);
  });

  it("rejeita dia_vencimento diferente de 15 ou 20", () => {
    const resultado = esquemaListarRecebimentos.safeParse({ ...base, dia_vencimento: 10 });
    expect(resultado.success).toBe(false);
  });
});