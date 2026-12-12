import { describe, expect, it, vi, beforeEach } from "vitest";

import type { ContextoOperacao } from "@/lib/dominio";
import { prisma } from "@/lib/prisma";
import { gerarPlanoParcelas, atualizarPlanoParcelas } from "@/modules/financeiro/server/parcelas";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    lead: { findFirst: vi.fn<() => Promise<{ id: string } | null>>() },
    parcela: {
      count: vi.fn<() => Promise<number>>(),
      aggregate: vi.fn<() => Promise<{ _max: { numero_parcela: number | null } }>>(),
      deleteMany: vi.fn<() => Promise<{ count: number }>>(),
      createMany: vi.fn<() => Promise<{ count: number }>>(),
      updateMany: vi.fn<() => Promise<{ count: number }>>(),
    },
    $transaction: vi.fn<() => Promise<void>>(),
  },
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

const entradaBase = {
  id_lead: "lead-1",
  valor_parcela: 100,
  quantidade_parcelas: 5,
  data_primeiro_vencimento: "2026-12-01",
};

function mockTransacao() {
  vi.mocked(prisma.$transaction).mockImplementation(async (cb: unknown) =>
    (cb as (tx: unknown) => Promise<void>)({
      parcela: { updateMany: vi.fn<() => Promise<{ count: number }>>(), createMany: vi.fn<() => Promise<{ count: number }>>(), deleteMany: vi.fn<() => Promise<{ count: number }>>() },
    }),
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.lead.findFirst).mockResolvedValue({ id: "lead-1" });
  vi.mocked(prisma.parcela.count).mockResolvedValue(0);
  vi.mocked(prisma.parcela.deleteMany).mockResolvedValue({ count: 0 });
  vi.mocked(prisma.parcela.createMany).mockResolvedValue({ count: 0 });
  vi.mocked(prisma.parcela.aggregate).mockResolvedValue({ _max: { numero_parcela: null } });
  mockTransacao();
});

describe("gerarPlanoParcelas (sem limite P12)", () => {
  it("aceita quando quantidade total resultante <= 120", async () => {
    const resultado = await gerarPlanoParcelas(contexto, entradaBase);
    expect(resultado.ok).toBe(true);
    expect(vi.mocked(prisma.$transaction)).toHaveBeenCalled();
  });

  it("aceita plano com mais de 12 parcelas (ex.: 60)", async () => {
    vi.mocked(prisma.parcela.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.parcela.aggregate).mockResolvedValueOnce({ _max: { numero_parcela: null } });
    const resultado = await gerarPlanoParcelas(contexto, { ...entradaBase, quantidade_parcelas: 60 });
    expect(resultado.ok).toBe(true);
    expect(prisma.$transaction).toHaveBeenCalled();
  });

  it("aceita numero final > 12 (plano longo)", async () => {
    vi.mocked(prisma.parcela.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.parcela.aggregate).mockResolvedValueOnce({ _max: { numero_parcela: 20 } });
    const resultado = await gerarPlanoParcelas(contexto, { ...entradaBase, quantidade_parcelas: 10 });
    expect(resultado.ok).toBe(true);
    expect(prisma.$transaction).toHaveBeenCalled();
  });
});

describe("atualizarPlanoParcelas (sem limite P12)", () => {
  it("aceita quando quantidade total resultante <= 120", async () => {
    vi.mocked(prisma.parcela.count).mockResolvedValueOnce(5);
    vi.mocked(prisma.parcela.count).mockResolvedValueOnce(2);
    vi.mocked(prisma.parcela.aggregate).mockResolvedValueOnce({ _max: { numero_parcela: 5 } });
    const resultado = await atualizarPlanoParcelas(contexto, { ...entradaBase, quantidade_parcelas: 4 });
    expect(resultado.ok).toBe(true);
  });

  it("aceita plano com mais de 12 parcelas", async () => {
    vi.mocked(prisma.parcela.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.parcela.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.parcela.aggregate).mockResolvedValueOnce({ _max: { numero_parcela: null } });
    const resultado = await atualizarPlanoParcelas(contexto, { ...entradaBase, quantidade_parcelas: 60 });
    expect(resultado.ok).toBe(true);
  });

  it("aceita numero final > 12 (plano longo)", async () => {
    vi.mocked(prisma.parcela.count).mockResolvedValueOnce(3);
    vi.mocked(prisma.parcela.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.parcela.aggregate).mockResolvedValueOnce({ _max: { numero_parcela: 20 } });
    const resultado = await atualizarPlanoParcelas(contexto, { ...entradaBase, quantidade_parcelas: 10 });
    expect(resultado.ok).toBe(true);
  });
});