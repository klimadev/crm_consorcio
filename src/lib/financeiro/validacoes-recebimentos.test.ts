import { describe, expect, it } from "vitest";

import { esquemaGerarParcelas, esquemaListarRecebimentos } from "@/lib/validacoes";

describe("esquemaGerarParcelas (limite P12)", () => {
  it("aceita quantidade_parcelas = 12", () => {
    const resultado = esquemaGerarParcelas.safeParse({
      id_lead: "lead-1",
      valor_parcela: 100,
      quantidade_parcelas: 12,
      data_primeiro_vencimento: "2026-12-01",
    });
    expect(resultado.success).toBe(true);
  });

  it("rejeita quantidade_parcelas = 13", () => {
    const resultado = esquemaGerarParcelas.safeParse({
      id_lead: "lead-1",
      valor_parcela: 100,
      quantidade_parcelas: 13,
      data_primeiro_vencimento: "2026-12-01",
    });
    expect(resultado.success).toBe(false);
    if (resultado.success) throw new Error("resultado deveria ter falhado");
    expect(resultado.error.issues.some((i) => i.path.includes("quantidade_parcelas"))).toBe(true);
  });

  it("rejeita quantidade_parcelas = 360 (limite antigo)", () => {
    const resultado = esquemaGerarParcelas.safeParse({
      id_lead: "lead-1",
      valor_parcela: 100,
      quantidade_parcelas: 360,
      data_primeiro_vencimento: "2026-12-01",
    });
    expect(resultado.success).toBe(false);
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
      aba: "inadimplencia",
      mes_referencia: "2026-10",
      aging: "31_60",
      pagina: 2,
      por_pagina: 25,
    });
    expect(resultado.success).toBe(true);
    if (!resultado.success) throw new Error("resultado deve ser valido");
    expect(resultado.data.aba).toBe("inadimplencia");
    expect(resultado.data.mes_referencia).toBe("2026-10");
    expect(resultado.data.aging).toBe("31_60");
    expect(resultado.data.pagina).toBe(2);
    expect(resultado.data.por_pagina).toBe(25);
  });

  it("aceita apenas campos antigos (sem aba) para compatibilidade", () => {
    const resultado = esquemaListarRecebimentos.safeParse(base);
    expect(resultado.success).toBe(true);
  });

  it("rejeita aging fora de em_atraso (valores validos apenas)", () => {
    const resultado = esquemaListarRecebimentos.safeParse({
      ...base,
      aging: "invalido",
    });
    expect(resultado.success).toBe(false);
  });

  it("limita por_pagina a 100", () => {
    const resultado = esquemaListarRecebimentos.safeParse({
      ...base,
      por_pagina: 101,
    });
    expect(resultado.success).toBe(false);
  });

  it("rejeita mes_referencia com mes invalido (00 ou 13)", () => {
    const invalido = esquemaListarRecebimentos.safeParse({ ...base, mes_referencia: "2026-99" });
    expect(invalido.success).toBe(false);
    const invalido2 = esquemaListarRecebimentos.safeParse({ ...base, mes_referencia: "2026-00" });
    expect(invalido2.success).toBe(false);
  });

  it("aceita mes_referencia com mes valido 01 e 12", () => {
    const janeiro = esquemaListarRecebimentos.safeParse({ ...base, mes_referencia: "2026-01" });
    expect(janeiro.success).toBe(true);
    const dezembro = esquemaListarRecebimentos.safeParse({ ...base, mes_referencia: "2026-12" });

    expect(dezembro.success).toBe(true);
  });
});
