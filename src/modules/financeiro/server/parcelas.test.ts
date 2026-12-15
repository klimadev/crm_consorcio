import { describe, expect, it, vi, beforeEach } from "vitest";

import type { ContextoOperacao } from "@/lib/dominio";
import { prisma } from "@/lib/prisma";
import { whereLeadsPorPerfil } from "@/lib/permissoes";
import { listarParcelas } from "@/modules/financeiro/server/parcelas";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    parcela: { findMany: vi.fn<any>(), count: vi.fn<any>() },
    lead: { findFirst: vi.fn<any>() },
  },
}));
vi.mock("@/lib/permissoes", () => ({ whereLeadsPorPerfil: vi.fn<any>() }));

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

const umaParcela = (id: string) => ({ id, status: "AGUARDANDO" } as never);

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(whereLeadsPorPerfil).mockResolvedValue({ id_empresa: "emp-1" } as never);
});

describe("listarParcelas (crm_parcels_list)", () => {
  it("devolve total real do escopo e tem_mais quando a lista excede o limite", async () => {
    vi.mocked(prisma.parcela.count).mockResolvedValue(949);
    vi.mocked(prisma.parcela.findMany).mockResolvedValue(Array.from({ length: 25 }, (_, i) => umaParcela(`p-${i + 1}`)));

    const resultado = await listarParcelas(contexto, { limit: 10 });

    expect(resultado).toEqual({
      ok: true,
      dados: {
        total: 949,
        tem_mais: true,
        parcelas: expect.any(Array),
      },
    });
    expect(resultado.dados.parcelas).toHaveLength(10);
    expect(prisma.parcela.count).toHaveBeenCalledWith({
      where: { id_empresa: "emp-1", lead: { id_empresa: "emp-1" } },
    });
    expect(prisma.parcela.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 11, where: { id_empresa: "emp-1", lead: { id_empresa: "emp-1" } } }),
    );
  });

  it("sem sobra além do limite, tem_mais é falso e total é a contagem real", async () => {
    vi.mocked(prisma.parcela.count).mockResolvedValue(3);
    vi.mocked(prisma.parcela.findMany).mockResolvedValue([umaParcela("p-1"), umaParcela("p-2"), umaParcela("p-3")]);

    const resultado = await listarParcelas(contexto, { limit: 50 });

    expect(resultado.dados.total).toBe(3);
    expect(resultado.dados.tem_mais).toBe(false);
    expect(resultado.dados.parcelas).toHaveLength(3);
    expect(prisma.parcela.findMany).toHaveBeenCalledWith(expect.objectContaining({ take: 51 }));
  });

  it("com pagina/limite pagina de verdade (skip) e devolve total_paginas", async () => {
    vi.mocked(prisma.parcela.count).mockResolvedValue(25);
    vi.mocked(prisma.parcela.findMany).mockResolvedValue(Array.from({ length: 11 }, (_, i) => umaParcela(`p-${i + 1}`)));
    const resultado = await listarParcelas(contexto, { pagina: 2, limite: 10 });
    expect(resultado.dados).toMatchObject({ total: 25, pagina: 2, limite: 10, total_paginas: 3, tem_mais: true });
    expect(resultado.dados.parcelas).toHaveLength(10);
    expect(prisma.parcela.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 10, take: 11 }));
  });

  it("respeita filtros de tab/status/id_lead na contagem do total", async () => {
    vi.mocked(prisma.lead.findFirst).mockResolvedValue({ id: "lead-x" });
    vi.mocked(prisma.parcela.count).mockResolvedValue(7);
    vi.mocked(prisma.parcela.findMany).mockResolvedValue([]);

    const resultado = await listarParcelas(contexto, { tab: "atrasados", id_lead: "lead-x", limit: 5 });

    expect(prisma.parcela.count).toHaveBeenCalledWith({
      where: {
        id_empresa: "emp-1",
        id_lead: "lead-x",
        status: { in: ["AGUARDANDO", "ATRASADA"] },
        data_pagamento: null,
        data_vencimento: { lt: expect.any(Date) },
      },
    });
    expect(prisma.parcela.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 6 }),
    );
    expect(resultado.dados.total).toBe(7);
    expect(resultado.dados.tem_mais).toBe(false);
  });
});
