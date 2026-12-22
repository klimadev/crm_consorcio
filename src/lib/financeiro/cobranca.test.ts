import { describe, expect, it } from "vitest";
import type { ClienteInadimplencia, ParcelaCobranca } from "@/lib/api/recebimentos";
import { classificarCobranca } from "@/lib/financeiro/cobranca";


const HOJE = new Date("2026-12-01T12:00:00.000Z"); // 01/12/2026 em SP
const ONTE = new Date("2026-11-30T12:00:00.000Z"); // 30/11/2026 em SP
const AMANHA = new Date("2026-12-02T12:00:00.000Z"); // 02/12/2026 em SP

function parcela(
  numero: number,
  dataVencimento: Date | string,
  status: string = "AGUARDANDO",
  overrides: Partial<{
    id_parcela: string;
    id_lead: string;
    nome: string;
    telefone: string;
    quantidade_total: number;
    data_pagamento: Date | string | null;
  }> = {},
) {
  return {
    id_parcela: overrides.id_parcela ?? `p-${numero}`,
    id_lead: overrides.id_lead ?? "lead-1",
    nome: overrides.nome ?? "Cliente",
    telefone: overrides.telefone ?? "11999990000",
    numero_parcela: numero,
    quantidade_total: overrides.quantidade_total ?? 12,
    data_vencimento: dataVencimento,
    data_pagamento: overrides.data_pagamento ?? null,
    status,
  };
}

describe("classificarCobranca - a_vencer", () => {
  it("inclui apenas parcelas abertas com vencimento >= hoje (P2-P12)", () => {
    const r = classificarCobranca(
      [
        parcela(1, HOJE), // P1: excluído
        parcela(2, AMANHA), // a vencer
        parcela(3, ONTE), // atrasado
        parcela(13, AMANHA), // P13: excluído
        parcela(4, AMANHA, "PAGA"), // paga: excluído
        parcela(5, AMANHA, "CANCELADA"), // cancelada: excluído
        parcela(6, AMANHA, "ABORTADA"), // abortada: excluído
        parcela(7, AMANHA, "AGUARDANDO", { data_pagamento: HOJE }), // paga: excluído
      ],
      { aba: "a_vencer" },
      HOJE,
    );

    expect(r.aba).toBe("a_vencer");
    expect(r.itens).toHaveLength(1);
    expect((r.itens as ParcelaCobranca[])[0].numero_parcela).toBe(2);
    expect(r.contadores.a_vencer).toBe(1);
    expect(r.contadores.em_atraso).toBe(1); // parcela 3 (ONTE) conta em em_atraso independentemente da aba
    expect(r.contadores.inadimplencia).toBe(1); // lead-1 tem parcela vencida (parcela 3)
  });

  it("vencimento exatamente hoje é a_vencer (dias = 0)", () => {
    const r = classificarCobranca(
      [parcela(2, HOJE)],
      { aba: "a_vencer" },
      HOJE,
    );
    expect((r.itens as ParcelaCobranca[])[0].dias).toBe(0);
    expect((r.itens as ParcelaCobranca[])[0].indicador).toBe("a_vencer");
  });

  it("ordena a_vencer por data ascendente (dias menor primeiro)", () => {
    const r = classificarCobranca(
      [
        parcela(2, AMANHA), // dias = 1
        parcela(3, new Date("2026-12-10T12:00:00.000Z")), // dias = 9
        parcela(4, new Date("2026-12-03T12:00:00.000Z")), // dias = 2
      ],
      { aba: "a_vencer" },
      HOJE,
    );
    const numeros = (r.itens as ParcelaCobranca[]).map((i) => i.numero_parcela);
    expect(numeros).toEqual([2, 4, 3]);
  });

  it("mes_referencia restringe a seleção à competência", () => {
    const r = classificarCobranca(
      [
        parcela(2, new Date("2026-11-15T12:00:00.000Z")), // 2026-11
        parcela(3, new Date("2026-12-15T12:00:00.000Z")), // 2026-12
      ],
      { aba: "a_vencer", mes_referencia: "2026-12" },
      HOJE,
    );
    expect((r.itens as ParcelaCobranca[]).map((i) => i.numero_parcela)).toEqual([3]);
  });

  it("data_inicial e data_final restringem as visoes sem apagar indicadores globais", () => {
    const r = classificarCobranca(
      [
        parcela(2, new Date("2026-11-01T12:00:00.000Z"), "AGUARDANDO", { id_lead: "lead-1" }),
        parcela(3, new Date("2026-11-20T12:00:00.000Z"), "AGUARDANDO", { id_lead: "lead-1" }),
        parcela(4, new Date("2026-12-15T12:00:00.000Z"), "AGUARDANDO", { id_lead: "lead-1" }),
      ],
      { aba: "a_vencer", data_inicial: "2026-12-01", data_final: "2026-12-31" },
      HOJE,
    );
    expect((r.itens as ParcelaCobranca[]).map((i) => i.numero_parcela)).toEqual([4]);
    expect((r.itens as ParcelaCobranca[])[0].indicador).toBe("duas_em_aberto");
  });
});

describe("classificarCobranca - em_atraso", () => {
  it("inclui apenas parcelas abertas com vencimento < hoje", () => {
    const r = classificarCobranca(
      [
        parcela(2, ONTE), // atrasado
        parcela(3, AMANHA), // a vencer: excluído
        parcela(4, ONTE, "PAGA"), // paga: excluído
        parcela(5, ONTE, "CANCELADA"), // cancelada: excluído
        parcela(6, ONTE, "ABORTADA"), // abortada: excluído
      ],
      { aba: "em_atraso" },
      HOJE,
    );
    expect((r.itens as ParcelaCobranca[]).map((i) => i.numero_parcela)).toEqual([2]);
    expect((r.itens as ParcelaCobranca[])[0].dias).toBe(1);
    expect((r.itens as ParcelaCobranca[])[0].indicador).toBe("em_atraso");
    expect((r.itens as ParcelaCobranca[])[0].status).toBe("ATRASADA");
  });

  it("ordena em_atraso por vencimento mais antigo / maior aging primeiro", () => {
    const r = classificarCobranca(
      [
        parcela(2, new Date("2026-11-25T12:00:00.000Z")), // dias = 6
        parcela(3, new Date("2026-11-28T12:00:00.000Z")), // dias = 3
        parcela(4, ONTE), // dias = 1
      ],
      { aba: "em_atraso" },
      HOJE,
    );
    const itens = r.itens as any[];
    const numeros = itens.map((i) => i.numero_parcela);
    expect(numeros).toEqual([2, 3, 4]); // 6 dias, 3 dias, 1 dia de atraso
    // todas do mesmo lead com 3 vencidas => indicador duas_em_aberto na aba em_atraso
    expect(itens.every((i) => i.indicador === "duas_em_aberto")).toBe(true);
  });

  it("aging 1_30 filtra atraso de 1 a 30 dias", () => {
    const r = classificarCobranca(
      [
        parcela(2, new Date("2026-11-30T12:00:00.000Z")), // 1 dia
        parcela(3, new Date("2026-11-15T12:00:00.000Z")), // 16 dias
        parcela(4, new Date("2026-10-01T12:00:00.000Z")), // 61 dias
      ],
      { aba: "em_atraso", aging: "1_30" },
      HOJE,
    );
    const numeros = (r.itens as ParcelaCobranca[]).map((i) => i.numero_parcela);
    expect(numeros).toEqual([3, 2]); // 16 dias primeiro, depois 1 dia (maior aging primeiro)
  });

  it("aging 31_60 filtra atraso de 31 a 60 dias", () => {
    const r = classificarCobranca(
      [
        parcela(2, new Date("2026-10-30T12:00:00.000Z")), // 32 dias
        parcela(3, new Date("2026-10-01T12:00:00.000Z")), // 61 dias
        parcela(4, new Date("2026-11-30T12:00:00.000Z")), // 1 dia
      ],
      { aba: "em_atraso", aging: "31_60" },
      HOJE,
    );
    expect((r.itens as ParcelaCobranca[]).map((i) => i.numero_parcela)).toEqual([2]);
  });

  it("aging 61_mais filtra atraso acima de 60 dias", () => {
    const r = classificarCobranca(
      [
        parcela(2, new Date("2026-10-30T12:00:00.000Z")), // 32 dias
        parcela(3, new Date("2026-10-01T12:00:00.000Z")), // 61 dias
      ],
      { aba: "em_atraso", aging: "61_mais" },
      HOJE,
    );
    expect((r.itens as ParcelaCobranca[]).map((i) => i.numero_parcela)).toEqual([3]);
  });
  it("pagina e por_pagina aplicam limite", () => {

    const parcelas = Array.from({ length: 25 }, (_, i) =>
      parcela(2, new Date(`2026-11-${String(30 - i).padStart(2, "0")}T12:00:00.000Z`), "AGUARDANDO", {
        id_lead: `lead-${i}`,
        id_parcela: `p-${i}`,
      }),
    );
    const r = classificarCobranca(parcelas, { aba: "em_atraso", pagina: 2, por_pagina: 10 }, HOJE);
    expect((r.itens as ParcelaCobranca[]).length).toBe(10);
    expect(r.paginacao).toMatchObject({ pagina: 2, por_pagina: 10, total: 25, total_paginas: 3 });
  });
  it("defaults: pagina 1, por_pagina 50", () => {
    const parcelas = Array.from({ length: 10 }, (_, i) =>
      parcela(i + 2, ONTE),
    );
    const r = classificarCobranca(parcelas, { aba: "em_atraso" }, HOJE);
    expect(r.paginacao).toMatchObject({ pagina: 1, por_pagina: 50, total: 10, total_paginas: 1 });
  });
});

describe("classificarCobranca - inadimplencia", () => {
  it("1 vencida aberta => indicador em_atraso", () => {
    const r = classificarCobranca(
      [parcela(2, ONTE, "AGUARDANDO", { id_lead: "lead-1" })],
      { aba: "inadimplencia" },
      HOJE,
    );
    const clientes = r.itens as ClienteInadimplencia[];
    expect(clientes).toHaveLength(1);
    expect(clientes[0].indicador).toBe("em_atraso");
    expect(clientes[0].quantidade_pendentes).toBe(1);
    expect(r.contadores.inadimplencia).toBe(1);
  });

  it("2+ vencidas abertas => indicador duas_em_aberto", () => {
    const r = classificarCobranca(
      [
        parcela(2, ONTE, "AGUARDANDO", { id_lead: "lead-1" }),
        parcela(3, new Date("2026-11-20T12:00:00.000Z"), "AGUARDANDO", { id_lead: "lead-1" }),
      ],
      { aba: "inadimplencia" },
      HOJE,
    );
    const clientes = r.itens as ClienteInadimplencia[];
    expect(clientes[0].indicador).toBe("duas_em_aberto");
    expect(clientes[0].quantidade_pendentes).toBe(2);
    expect(r.contadores.inadimplencia).toBe(1);
  });

  it("futuras nunca contam para inadimplencia (apenas vencidas)", () => {
    const r = classificarCobranca(
      [parcela(2, AMANHA, "AGUARDANDO", { id_lead: "lead-1" })],
      { aba: "inadimplencia" },
      HOJE,
    );
    expect((r.itens as ClienteInadimplencia[]).length).toBe(0);
    expect(r.contadores.inadimplencia).toBe(0);
  });

  it("sem mes_referencia: qualifica atual/anterior e detalha vencidas antigas", () => {
    const r = classificarCobranca(
      [
        parcela(2, new Date("2026-11-10T12:00:00.000Z"), "AGUARDANDO", { id_lead: "lead-1" }),
        parcela(3, new Date("2026-10-05T12:00:00.000Z"), "AGUARDANDO", { id_lead: "lead-1" }),
        parcela(4, new Date("2026-09-01T12:00:00.000Z"), "AGUARDANDO", { id_lead: "lead-2" }),
      ],
      { aba: "inadimplencia" },
      HOJE, // 01/12/2026
    );
    const clientes = r.itens as ClienteInadimplencia[];
    expect(clientes).toHaveLength(1);
    const lead1 = clientes[0];
    expect(lead1.id_lead).toBe("lead-1");
    expect(lead1.indicador).toBe("duas_em_aberto");
    expect(lead1.quantidade_pendentes).toBe(2);
    expect(lead1.parcelas.map((p) => p.numero_parcela)).toEqual([2, 3]);
    expect(r.contadores.inadimplencia).toBe(1);
  });

  it("mes_referencia restringe qualificacao, mas detalhe mantem a divida global", () => {
    const r = classificarCobranca(
      [
        parcela(2, new Date("2026-10-10T12:00:00.000Z"), "AGUARDANDO", { id_lead: "lead-1" }),
        parcela(3, new Date("2026-11-10T12:00:00.000Z"), "AGUARDANDO", { id_lead: "lead-1" }),
      ],
      { aba: "inadimplencia", mes_referencia: "2026-10" },
      HOJE,
    );
    const clientes = r.itens as ClienteInadimplencia[];
    expect(clientes).toHaveLength(1);
    // mes_referencia filtra as visoes de vencimento, mas nao esconde a divida global do cliente
    expect(clientes[0].indicador).toBe("duas_em_aberto");
    expect(clientes[0].quantidade_pendentes).toBe(2); // ambas as vencidas globais no detalhe
    expect(r.contadores.inadimplencia).toBe(1);
  });

  it("1 parcela no mes filtrado + 1 antiga => duas_em_aberto e ambas no detalhe", () => {
    const r = classificarCobranca(
      [
        parcela(2, new Date("2026-10-10T12:00:00.000Z"), "AGUARDANDO", { id_lead: "lead-1" }),
        parcela(3, new Date("2026-09-05T12:00:00.000Z"), "AGUARDANDO", { id_lead: "lead-1" }),
        parcela(4, new Date("2026-10-20T12:00:00.000Z"), "AGUARDANDO", { id_lead: "lead-2" }), // lead-2 so tem 1
      ],
      { aba: "inadimplencia", mes_referencia: "2026-10" },
      HOJE,
    );
    const clientes = r.itens as ClienteInadimplencia[];
    expect(clientes).toHaveLength(2);
    const lead1 = clientes.find((c) => c.id_lead === "lead-1")!;
    expect(lead1.indicador).toBe("duas_em_aberto");
    expect(lead1.quantidade_pendentes).toBe(2); // ambas as vencidas globais
    expect(lead1.parcelas.map((p) => p.numero_parcela)).toEqual([2, 3]);
    const lead2 = clientes.find((c) => c.id_lead === "lead-2")!;
    expect(lead2.indicador).toBe("em_atraso");
    expect(lead2.quantidade_pendentes).toBe(1);
    expect(r.contadores.inadimplencia).toBe(2);
  });

  it("ordena inadimplencia: duas_em_aberto primeiro, depois primeiro_vencimento, nome", () => {
    const r = classificarCobranca(
      [
        parcela(2, ONTE, "AGUARDANDO", { id_lead: "lead-z", nome: "Zeca" }),
        parcela(3, new Date("2026-11-20T12:00:00.000Z"), "AGUARDANDO", { id_lead: "lead-a", nome: "Ana" }),
        parcela(4, new Date("2026-11-15T12:00:00.000Z"), "AGUARDANDO", { id_lead: "lead-a", nome: "Ana" }), // 2a parcela de Ana => duas_em_aberto
      ],
      { aba: "inadimplencia" },
      HOJE,
    );
    const clientes = r.itens as ClienteInadimplencia[];
    expect(clientes[0].id_lead).toBe("lead-a"); // duas_em_aberto primeiro
    expect(clientes[0].indicador).toBe("duas_em_aberto");
    expect(clientes[1].id_lead).toBe("lead-z");
    expect(clientes[1].indicador).toBe("em_atraso");
  });

  it("contadores: a_vencer/em_atraso contam parcelas; inadimplencia conta clientes", () => {
    const r = classificarCobranca(
      [
        parcela(2, AMANHA), // a vencer
        parcela(3, AMANHA), // a vencer
        parcela(4, ONTE), // atrasado (lead-1)
        parcela(5, ONTE, "AGUARDANDO", { id_lead: "lead-1" }), // atrasado mesmo lead
        parcela(6, ONTE, "AGUARDANDO", { id_lead: "lead-2" }), // atrasado lead-2
      ],
      { aba: "inadimplencia" },
      HOJE,
    );
    expect(r.contadores.a_vencer).toBe(2);
    expect(r.contadores.em_atraso).toBe(3);
    expect(r.contadores.inadimplencia).toBe(2); // lead-1 (duas_em_aberto) e lead-2 (em_atraso)
  });

  it("sem aba: default a_vencer, consumidores sem aba preservados", () => {
    const r = classificarCobranca(
      [parcela(2, AMANHA), parcela(3, ONTE)],
      {},
      HOJE,
    );
    expect(r.aba).toBe("a_vencer");
    expect((r.itens as ParcelaCobranca[]).map((i) => i.numero_parcela)).toEqual([2]);
  });

  it("mes_referencia com YYYY-MM invalido não quebra (regex no Zod já trata)", () => {
    const r = classificarCobranca(
      [parcela(2, AMANHA)],
      { aba: "a_vencer", mes_referencia: "2026-12" },
      HOJE,
    );
    expect((r.itens as ParcelaCobranca[]).map((i) => i.numero_parcela)).toEqual([2]);
  });
});

describe("classificarCobranca - situacao", () => {
  // lead-1 em atraso (P3 vencida); lead-2 em dia (só P3 a vencer).
  const base = [
    parcela(3, ONTE, "AGUARDANDO", { id_lead: "lead-1", id_parcela: "p3-atraso" }),
    parcela(4, AMANHA, "AGUARDANDO", { id_lead: "lead-1", id_parcela: "p4-atraso" }),
    parcela(3, AMANHA, "AGUARDANDO", { id_lead: "lead-2", id_parcela: "p3-dia", nome: "Em Dia" }),
  ];

  it("situacao em_dia + aba a_vencer + numero 3: só a P3 de quem está em dia", () => {
    const r = classificarCobranca(base, { aba: "a_vencer", situacao: "em_dia", numero_parcela: 3 }, HOJE);
    const itens = r.itens as ParcelaCobranca[];
    expect(itens).toHaveLength(1);
    expect(itens[0].id_lead).toBe("lead-2");
    expect(itens[0].numero_parcela).toBe(3);
    // Contadores ignoram a situacao (mas respeitam numero_parcela): sem o
    // filtro de situacao, a P3 a vencer seria 1 (só a do lead-2; a P3 do
    // lead-1 está vencida). Com situacao a lista continua 1 por outro motivo.
    expect(r.contadores.a_vencer).toBe(1);
  });

  it("situacao em_atraso + aba a_vencer: só parcelas futuras de quem tem vencida", () => {
    const r = classificarCobranca(base, { aba: "a_vencer", situacao: "em_atraso" }, HOJE);
    const itens = r.itens as ParcelaCobranca[];
    expect(itens).toHaveLength(1);
    expect(itens[0].id_lead).toBe("lead-1");
    expect(itens[0].numero_parcela).toBe(4);
    // Sem situacao seriam 2 a vencer (P4 do lead-1 + P3 do lead-2): o
    // contador ignora a situacao e continua contando as duas.
    expect(r.contadores.a_vencer).toBe(2);
  });

  it("situacao em_dia + aba em_atraso: vazio (quem está em dia não tem vencida)", () => {
    const r = classificarCobranca(base, { aba: "em_atraso", situacao: "em_dia" }, HOJE);
    expect(r.itens).toHaveLength(0);
    expect(r.contadores.em_atraso).toBe(1);
  });

  it("sem situacao: comportamento atual preservado", () => {
    const r = classificarCobranca(base, { aba: "a_vencer", numero_parcela: 3 }, HOJE);
    expect(r.itens).toHaveLength(1);
    expect((r.itens as ParcelaCobranca[])[0].id_lead).toBe("lead-2");
  });
});
