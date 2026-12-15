import { describe, expect, it, vi, beforeEach } from "vitest";

import type { ContextoOperacao } from "@/lib/dominio";
import { prisma } from "@/lib/prisma";
import {
  consultarResumoAgregado,
  consultarBucketsMensais,
  consultarCarteiraPorLead,
  consultarRecebidosPorFuncionario,
  consultarTotalRecebidoAnterior,
} from "@/lib/financeiro/consultas-recebimentos";
import { montarCarteira } from "@/lib/financeiro/carteira";
import { lerCacheRecebimentos, gravarCacheRecebimentos } from "@/lib/financeiro/cache-recebimentos";
import { inicioDoDia } from "@/lib/financeiro/parcelas";
import { obterRecebimentos } from "@/modules/financeiro/server/recebimentos";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    parcela: {
      groupBy: vi.fn<[unknown], Promise<unknown>>(),
      findMany: vi.fn<[unknown], Promise<unknown>>(),
    },
    lead: { findMany: vi.fn<[unknown], Promise<unknown>>() },
    funcionario: { findMany: vi.fn<[unknown], Promise<unknown>>() },
  },
}));

vi.mock("@/lib/financeiro/consultas-recebimentos", () => ({
  consultarResumoAgregado: vi.fn<[unknown, unknown, unknown], Promise<unknown>>(),
  consultarBucketsMensais: vi.fn<[unknown, unknown], Promise<unknown>>(),
  consultarCarteiraPorLead: vi.fn<[unknown, unknown, unknown], Promise<unknown>>(),
  consultarRecebidosPorFuncionario: vi.fn<[unknown, unknown], Promise<unknown>>(),
  consultarTotalRecebidoAnterior: vi.fn<[unknown, unknown, unknown], Promise<unknown>>(),
}));

vi.mock("@/lib/financeiro/carteira", () => ({
  montarCarteira: vi.fn<[unknown], unknown[]>(),
}));

vi.mock("@/lib/financeiro/cache-recebimentos", () => ({
  lerCacheRecebimentos: vi.fn<[unknown], unknown>(),
  gravarCacheRecebimentos: vi.fn<[unknown, unknown], void>(),
}));

vi.mock("@/lib/financeiro/parcelas", () => ({
  inicioDoDia: vi.fn<(data?: Date | string) => Date>(),
}));

const contexto: ContextoOperacao = {
  id_usuario: "user-1",
  id_titular: "user-1",
  tipo_titular: "CONTA_EMPRESA",
  id_empresa: "emp-1",
  perfil: "EMPRESA",
  id_pdv: null,
  id_chave_api: null,
  id_agente: null,
  origem: "WEB",
  correlation_id: "corr-1",
  permitir_outbound_whatsapp: true,
};

const HOJE = new Date("2026-12-01T00:00:00.000Z");

function resumoAggMock(overrides: Record<string, unknown> = {}) {
  return {
    totalRecebido: 0,
    totalAtrasado: 0,
    totalEmAberto: 0,
    totalRecebidoPeriodo: 0,
    quantidadeRecebidas: 0,
    quantidadePendentes: 0,
    quantidadeAtrasadas: 0,
    quantidadeMonitoradas: 0,
    quantidadeCanceladas: 0,
    totalCancelado: 0,
    quantidadeAbortadas: 0,
    totalAbortado: 0,
    quantidadePerdidas: 0,
    totalPerdido: 0,
    parcelasVencendo7Dias: 0,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(inicioDoDia).mockReturnValue(HOJE);
  vi.mocked(consultarResumoAgregado).mockResolvedValue(resumoAggMock());
  vi.mocked(consultarBucketsMensais).mockResolvedValue([]);
  vi.mocked(consultarCarteiraPorLead).mockResolvedValue({
    grupoAtraso: [],
    grupoAguardando: [],
    grupoPagasPeriodo: [],
  });
  vi.mocked(consultarTotalRecebidoAnterior).mockResolvedValue(0);
  vi.mocked(consultarRecebidosPorFuncionario).mockResolvedValue([]);
  vi.mocked(prisma.parcela.groupBy).mockResolvedValue([]);
  vi.mocked(prisma.parcela.findMany).mockResolvedValue([]);
  vi.mocked(prisma.lead.findMany).mockResolvedValue([]);
  vi.mocked(prisma.funcionario.findMany).mockResolvedValue([]);
  vi.mocked(montarCarteira).mockReturnValue([]);
  vi.mocked(lerCacheRecebimentos).mockReturnValue(null);
});

describe("obterRecebimentos (cobranca)", () => {
  it("sem aba: preserva resposta antiga sem cobranca", async () => {
    const resultado = await obterRecebimentos(contexto, {});
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) throw new Error("resultado deve ser ok");
    expect(resultado.dados.cobranca).toBeUndefined();
    // Cache chave nao inclui filtros de cobranca
    const chave = gravarCacheRecebimentos.mock.calls[0]?.[0] ?? "";
    expect(chave).not.toContain("|inadimplencia|");
  });

  it("aba a_vencer: retorna cobranca com parcelas a vencer", async () => {
    vi.mocked(prisma.parcela.findMany).mockResolvedValue([
      {
        id: "p-1",
        id_lead: "lead-1",
        numero_parcela: 2,
        quantidade_total: 12,
        data_vencimento: new Date("2026-12-05T00:00:00.000Z"),
        data_pagamento: null,
        status: "AGUARDANDO",
        lead: { id: "lead-1", nome: "João", telefone: "11999990001" },
      },
    ]);

    const resultado = await obterRecebimentos(contexto, { aba: "a_vencer" });
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) throw new Error("resultado deve ser ok");
    expect(resultado.dados.cobranca).toBeDefined();
    expect(resultado.dados.cobranca!.aba).toBe("a_vencer");
    const itens = resultado.dados.cobranca.itens as any[];
    expect(itens).toHaveLength(1);
    expect(itens[0].numero_parcela).toBe(2);
    expect(itens[0].indicador).toBe("a_vencer");
    expect(resultado.dados.cobranca.contadores.a_vencer).toBe(1);
  });

  it("aba em_atraso: retorna cobranca com parcelas vencidas (nao confia no ATRASADA salvo)", async () => {
    vi.mocked(prisma.parcela.findMany).mockResolvedValue([
      {
        id: "p-1",
        id_lead: "lead-1",
        numero_parcela: 3,
        quantidade_total: 12,
        data_vencimento: new Date("2026-11-25T00:00:00.000Z"), // vencida
        data_pagamento: null,
        status: "AGUARDANDO", // status persistido nao e ATRASADA, mas data e vencida
        lead: { id: "lead-1", nome: "João", telefone: "11999990001" },
      },
    ]);

    const resultado = await obterRecebimentos(contexto, { aba: "em_atraso" });
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) throw new Error("resultado deve ser ok");
    expect(resultado.dados.cobranca!.aba).toBe("em_atraso");
    const itens = resultado.dados.cobranca.itens as any[];
    expect(itens).toHaveLength(1);
    expect(itens[0].dias).toBeGreaterThan(0);
  });

  it("aba inadimplencia: 1 vencida => em_atraso, 2+ => duas_em_aberto", async () => {
    vi.mocked(prisma.parcela.findMany).mockResolvedValue([
      {
        id: "p-1",
        id_lead: "lead-1",
        numero_parcela: 2,
        quantidade_total: 12,
        data_vencimento: new Date("2026-11-20T00:00:00.000Z"),
        data_pagamento: null,
        status: "AGUARDANDO",
        lead: { id: "lead-1", nome: "João", telefone: "11999990001" },
      },
      {
        id: "p-2",
        id_lead: "lead-1",
        numero_parcela: 3,
        quantidade_total: 12,
        data_vencimento: new Date("2026-11-25T00:00:00.000Z"),
        data_pagamento: null,
        status: "AGUARDANDO",
        lead: { id: "lead-1", nome: "João", telefone: "11999990001" },
      },
    ]);

    const resultado = await obterRecebimentos(contexto, { aba: "inadimplencia" });
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) throw new Error("resultado deve ser ok");
    expect(resultado.dados.cobranca!.aba).toBe("inadimplencia");
    const itens = resultado.dados.cobranca.itens as any[];
    expect(itens).toHaveLength(1);
    expect(itens[0].indicador).toBe("duas_em_aberto");
    expect(itens[0].quantidade_pendentes).toBe(2);
    expect(resultado.dados.cobranca.contadores.inadimplencia).toBe(1);
  });

  it("P1 e P13 sao excluidos da cobranca", async () => {
    vi.mocked(prisma.parcela.findMany).mockResolvedValue([
      {
        id: "p-1",
        id_lead: "lead-1",
        numero_parcela: 1,
        quantidade_total: 12,
        data_vencimento: new Date("2026-11-20T00:00:00.000Z"),
        data_pagamento: null,
        status: "AGUARDANDO",
        lead: { id: "lead-1", nome: "João", telefone: "11999990001" },
      },
      {
        id: "p-13",
        id_lead: "lead-1",
        numero_parcela: 13,
        quantidade_total: 12,
        data_vencimento: new Date("2026-11-20T00:00:00.000Z"),
        data_pagamento: null,
        status: "AGUARDANDO",
        lead: { id: "lead-1", nome: "João", telefone: "11999990001" },
      },
    ]);

    const resultado = await obterRecebimentos(contexto, { aba: "em_atraso" });
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) throw new Error("resultado deve ser ok");
    const itens = resultado.dados.cobranca!.itens as any[];
    expect(itens).toHaveLength(0); // P1 e P13 excluídos
  });

  it("cache chave inclui filtros de cobranca", async () => {
    vi.mocked(prisma.parcela.findMany).mockResolvedValue([]);
    await obterRecebimentos(contexto, { aba: "inadimplencia", mes_referencia: "2026-11", aging: "31_60", pagina: 2, por_pagina: 25 });
    const chave = gravarCacheRecebimentos.mock.calls[0]?.[0] ?? "";
    expect(chave).toContain("|inadimplencia|");
    expect(chave).toContain("|2026-11|");
    expect(chave).toContain("|31_60|");
    expect(chave).toContain("|2|");
    expect(chave.endsWith("|25")).toBe(true);
  });
});
