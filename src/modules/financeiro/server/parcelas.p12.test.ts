import { describe, expect, it, vi, beforeEach } from "vitest";

import type { ContextoOperacao } from "@/lib/dominio";
import { prisma } from "@/lib/prisma";
import { gerarPlanoParcelas, atualizarPlanoParcelas } from "@/modules/financeiro/server/parcelas";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    lead: { findFirst: vi.fn<[unknown], Promise<unknown>>() },
    parcela: {
      count: vi.fn<[unknown], Promise<unknown>>(),
      deleteMany: vi.fn<[unknown], Promise<unknown>>(),
      createMany: vi.fn<[unknown], Promise<unknown>>(),
      aggregate: vi.fn<[unknown], Promise<unknown>>(),
    },
    $transaction: vi.fn<[unknown], Promise<unknown>>(),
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
  vi.mocked(prisma.$transaction).mockImplementation(async (cb: any) =>
    cb({
      parcela: {
        updateMany: vi.fn<[unknown], Promise<unknown>>().mockResolvedValue({ count: 0 }),
        deleteMany: vi.fn<[unknown], Promise<unknown>>().mockResolvedValue({ count: 0 }),
        createMany: vi.fn<[unknown], Promise<unknown>>().mockResolvedValue({ count: 0 }),
      },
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

describe("gerarPlanoParcelas (limite P12)", () => {
  it("aceita quando quantidade total resultante <= 12 e maior numero final <= 12", async () => {
    const resultado = await gerarPlanoParcelas(contexto, entradaBase);
    expect(resultado.ok).toBe(true);
    expect(vi.mocked(prisma.$transaction)).toHaveBeenCalled();
  });

  it("rejeita quando quantidade total resultante > 12 sem escrita parcial", async () => {
    vi.mocked(prisma.parcela.count).mockResolvedValueOnce(10);
    vi.mocked(prisma.parcela.aggregate).mockResolvedValueOnce({ _max: { numero_parcela: 10 } });
    const resultado = await gerarPlanoParcelas(contexto, { ...entradaBase, quantidade_parcelas: 3 });
    expect(resultado.ok).toBe(false);
    expect(resultado.codigo).toBe("VALIDACAO");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejeita quando maior numero final > 12 mesmo que quantidade total <= 12", async () => {
    vi.mocked(prisma.parcela.count).mockResolvedValueOnce(3);
    vi.mocked(prisma.parcela.aggregate).mockResolvedValueOnce({ _max: { numero_parcela: 12 } });
    const resultado = await gerarPlanoParcelas(contexto, { ...entradaBase, quantidade_parcelas: 1 });
    expect(resultado.ok).toBe(false);
    expect(resultado.codigo).toBe("VALIDACAO");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejeita quantidade_parcelas = 13 (Zod max 12)", async () => {
    const resultado = await gerarPlanoParcelas(contexto, { ...entradaBase, quantidade_parcelas: 13 });
    expect(resultado.ok).toBe(false);
    expect(resultado.codigo).toBe("VALIDACAO");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("atualizarPlanoParcelas (limite P12)", () => {
  it("aceita quando quantidade total resultante <= 12 e maior numero final <= 12", async () => {
    vi.mocked(prisma.parcela.count).mockResolvedValueOnce(5); // existentes
    vi.mocked(prisma.parcela.count).mockResolvedValueOnce(2); // pendentes
    vi.mocked(prisma.parcela.aggregate).mockResolvedValueOnce({ _max: { numero_parcela: 5 } });
    const resultado = await atualizarPlanoParcelas(contexto, { ...entradaBase, quantidade_parcelas: 4 });
    expect(resultado.ok).toBe(true);
  });

  it("rejeita quando quantidade total resultante > 12", async () => {
    vi.mocked(prisma.parcela.count).mockResolvedValueOnce(10);
    vi.mocked(prisma.parcela.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.parcela.aggregate).mockResolvedValueOnce({ _max: { numero_parcela: 10 } });
    const resultado = await atualizarPlanoParcelas(contexto, { ...entradaBase, quantidade_parcelas: 3 });
    expect(resultado.ok).toBe(false);
    expect(resultado.codigo).toBe("VALIDACAO");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("rejeita quando maior numero final > 12", async () => {
    vi.mocked(prisma.parcela.count).mockResolvedValueOnce(3);
    vi.mocked(prisma.parcela.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.parcela.aggregate).mockResolvedValueOnce({ _max: { numero_parcela: 12 } });
    const resultado = await atualizarPlanoParcelas(contexto, { ...entradaBase, quantidade_parcelas: 1 });
    expect(resultado.ok).toBe(false);
    expect(resultado.codigo).toBe("VALIDACAO");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("nao apaga planos legados > 12 (permanecem intactos se rejeitado)", async () => {
    vi.mocked(prisma.parcela.count).mockResolvedValueOnce(15);
    vi.mocked(prisma.parcela.count).mockResolvedValueOnce(0);
    vi.mocked(prisma.parcela.aggregate).mockResolvedValueOnce({ _max: { numero_parcela: 15 } });
    const resultado = await atualizarPlanoParcelas(contexto, { ...entradaBase, quantidade_parcelas: 1 });
    expect(resultado.ok).toBe(false);
    expect(prisma.parcela.deleteMany).not.toHaveBeenCalled();
    expect(prisma.parcela.createMany).not.toHaveBeenCalled();
  });
});
