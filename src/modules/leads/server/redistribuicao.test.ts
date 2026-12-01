import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoOperacao } from "@/lib/dominio";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    funcionario: { findMany: vi.fn<any>() },
    estagioFunil: { findFirst: vi.fn<any>() },
    lead: { findMany: vi.fn<any>(), updateMany: vi.fn<any>(), groupBy: vi.fn<any>() },
  },
}));

import { prisma } from "@/lib/prisma";
import { redistribuirLeads } from "./redistribuicao";

const contexto: ContextoOperacao = {
  id_usuario: "ger-1", id_titular: "ger-1", tipo_titular: "FUNCIONARIO",
  id_empresa: "emp-1", perfil: "GERENTE", id_pdv: "pdv-1",
  id_chave_api: "key-1", id_agente: null, origem: "MCP", correlation_id: "corr-1",
  permitir_outbound_whatsapp: false,
};

describe("redistribuição de leads no núcleo", () => {
  beforeEach(() => vi.clearAllMocks());

  it("GERENTE não pode ampliar o filtro para outro PDV", async () => {
    vi.mocked(prisma.funcionario.findMany).mockResolvedValue([]);
    const resultado = await redistribuirLeads.executar(contexto, { modo: "indefinidos", id_pdv: "pdv-2" });
    expect(resultado).toMatchObject({ ok: true, dados: { avaliados: 0 } });
    expect(prisma.funcionario.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id_empresa: "emp-1", ativo: true, cargo: "COLABORADOR", id_pdv: "pdv-1" },
    }));
  });

  it("redistribui indefinidos no tenant com round-robin do PDV", async () => {
    vi.mocked(prisma.funcionario.findMany).mockResolvedValue([
      { id: "func-1", id_pdv: "pdv-1", nome: "A" },
      { id: "func-2", id_pdv: "pdv-1", nome: "B" },
    ] as never);
    vi.mocked(prisma.estagioFunil.findFirst).mockResolvedValue({ id: "est-indefinido" } as never);
    vi.mocked(prisma.lead.findMany).mockResolvedValue([{
      id: "lead-1", id_funcionario: "func-1", funcionario: { id: "func-1", id_pdv: "pdv-1" },
    }] as never);
    vi.mocked(prisma.lead.updateMany).mockResolvedValue({ count: 1 });

    const resultado = await redistribuirLeads.executar(contexto, { modo: "indefinidos" });

    expect(resultado).toMatchObject({ ok: true, dados: { reatribuidos: 1 } });
    expect(prisma.lead.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id_empresa: "emp-1", id_estagio: "est-indefinido" }),
    }));
    expect(prisma.lead.updateMany).toHaveBeenCalledWith({
      where: { id: "lead-1", id_empresa: "emp-1" },
      data: { id_funcionario: "func-1" },
    });
  });

  it("COLABORADOR não executa redistribuição", async () => {
    const resultado = await redistribuirLeads.executar({ ...contexto, perfil: "COLABORADOR" }, {});
    expect(resultado).toMatchObject({ ok: false, codigo: "SEM_PERMISSAO" });
    expect(prisma.funcionario.findMany).not.toHaveBeenCalled();
  });
});
