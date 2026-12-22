import { describe, expect, it, vi } from "vitest";

import type { PrismaClient } from "@prisma/client";
import { buscarParcelasCobranca } from "@/lib/financeiro/cobranca-servico";

function criarPrismaMock(parcelas: unknown[], leads: unknown[] = []) {
  return {
    parcela: {
      findMany: vi.fn<[unknown], Promise<unknown[]>>().mockResolvedValue(parcelas),
    },
    lead: {
      findMany: vi.fn<[unknown], Promise<unknown[]>>().mockResolvedValue(leads),
    },
  } as unknown as PrismaClient;
}

describe("buscarParcelasCobranca", () => {
  it("seleciona apenas campos necessários e filtra P2-P12, abertas", async () => {
    const prisma = criarPrismaMock([]);
    await buscarParcelasCobranca(prisma, "emp-1", {});

    const call = prisma.parcela.findMany.mock.calls[0][0];
    expect(call.where).toMatchObject({
      id_empresa: "emp-1",
      data_pagamento: null,
      status: { notIn: ["PAGA", "CANCELADA", "ABORTADA"] },
      numero_parcela: { gte: 2, lte: 12 },
    });
    expect(call.select).toMatchObject({
      id: true,
      id_lead: true,
      numero_parcela: true,
      quantidade_total: true,
      data_vencimento: true,
      data_pagamento: true,
      status: true,
      lead: { select: { id: true, nome: true, telefone: true } },
    });
  });

  it("nao aplica recorte de vencimento no SQL (data restringe apenas as visoes)", async () => {
    const prisma = criarPrismaMock([]);
    await buscarParcelasCobranca(prisma, "emp-1", {
      data_inicial: "2026-10-01",
      data_final: "2026-10-31",
    });

    const call = prisma.parcela.findMany.mock.calls[0][0];
    expect(call.where.data_vencimento).toBeUndefined();
    expect(call.where.numero_parcela).toMatchObject({ gte: 2, lte: 12 });
  });

  it("aplica filtro de busca via lead", async () => {
    // 'joao' casa 'João' (sem acento/caixa) resolvendo ids na base da empresa.
    const prisma = criarPrismaMock([], [
      { id: "lead-1", nome: "João Silva", telefone: "11999990000", funcionario: null },
      { id: "lead-2", nome: "Maria Souza", telefone: "11988880000", funcionario: null },
    ]);
    await buscarParcelasCobranca(prisma, "emp-1", { busca: "joao" });

    const callLead = prisma.lead.findMany.mock.calls[0][0] as { where: unknown };
    expect(callLead.where).toEqual({ id_empresa: "emp-1" });
    const call = prisma.parcela.findMany.mock.calls[0][0];
    expect(call.where).toMatchObject({ id_lead: { in: ["lead-1"] } });
    // Sem o OR accent-sensitive antigo no lead da parcela.
    expect(call.where.lead).toBeUndefined();
  });

  it("busca sem casamento resolve conjunto vazio (id in [])", async () => {
    const prisma = criarPrismaMock([], [
      { id: "lead-1", nome: "João Silva", telefone: "11999990000", funcionario: null },
    ]);
    await buscarParcelasCobranca(prisma, "emp-1", { busca: "xyz" });

    const call = prisma.parcela.findMany.mock.calls[0][0];
    expect(call.where.id).toEqual({ in: [] });
  });

  it("busca casa por telefone, funcionario e pdv sem acento", async () => {
    const prisma = criarPrismaMock([], [
      {
        id: "lead-3",
        nome: "Ana",
        telefone: "11977770000",
        funcionario: { nome: "José Lima", pdv: { nome: "São Paulo" } },
      },
    ]);
    await buscarParcelasCobranca(prisma, "emp-1", { busca: "jose" });
    expect(prisma.parcela.findMany.mock.calls[0][0].where).toMatchObject({ id_lead: { in: ["lead-3"] } });

    vi.clearAllMocks();
    const prisma2 = criarPrismaMock([], [
      {
        id: "lead-3",
        nome: "Ana",
        telefone: "11977770000",
        funcionario: { nome: "José Lima", pdv: { nome: "São Paulo" } },
      },
    ]);
    await buscarParcelasCobranca(prisma2, "emp-1", { busca: "111" });
    // telefone não contém 111 -> vazio
    expect(prisma2.parcela.findMany.mock.calls[0][0].where.id).toEqual({ in: [] });
  });

  it("aplica filtro de funcionario e pdv via lead", async () => {
    const prisma = criarPrismaMock([]);
    await buscarParcelasCobranca(prisma, "emp-1", {
      id_funcionario: "func-1",
      id_pdv: "pdv-1",
    });

    const call = prisma.parcela.findMany.mock.calls[0][0];
    expect(call.where.lead).toMatchObject({
      id_funcionario: "func-1",
      funcionario: { id_pdv: "pdv-1" },
    });
  });

  it("sem filtros de lead não faz join desnecessário", async () => {
    const prisma = criarPrismaMock([]);
    await buscarParcelasCobranca(prisma, "emp-1", {});

    const call = prisma.parcela.findMany.mock.calls[0][0];
    expect(call.where.lead).toBeUndefined();
  });

  it("mes_referencia nao cria recorte no SQL (aplicado em JS por classificarCobranca)", async () => {
    const prisma = criarPrismaMock([]);
    await buscarParcelasCobranca(prisma, "emp-1", {
      mes_referencia: "2026-10",
    });

    const call = prisma.parcela.findMany.mock.calls[0][0];
    expect(call.where.data_vencimento).toBeUndefined();
    expect(call.where.numero_parcela).toMatchObject({ gte: 2, lte: 12 });
  });

  it("mapeia resultado para formato ParcelaEntrada", async () => {
    const vencimento = new Date("2026-10-15T00:00:00.000Z");
    const prisma = criarPrismaMock([
      {
        id: "parcela-1",
        id_lead: "lead-1",
        numero_parcela: 3,
        quantidade_total: 12,
        data_vencimento: vencimento,
        data_pagamento: null,
        status: "AGUARDANDO",
        lead: { id: "lead-1", nome: "João", telefone: "11999990001" },
      },
    ]);

    const resultado = await buscarParcelasCobranca(prisma, "emp-1", {});
    expect(resultado).toHaveLength(1);
    expect(resultado[0]).toMatchObject({
      id_parcela: "parcela-1",
      id_lead: "lead-1",
      nome: "João",
      telefone: "11999990001",
      numero_parcela: 3,
      quantidade_total: 12,
      data_vencimento: vencimento,
      data_pagamento: null,
      status: "AGUARDANDO",
    });
  });
});
