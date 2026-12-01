import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: { auditoriaMcp: { findMany: vi.fn<any>(), count: vi.fn<any>() } },
}));

import { prisma } from "@/lib/prisma";
import { listarHistoricoMcp } from "@/lib/mcp/historico";

const contexto = {
  id_usuario: "func-1",
  id_titular: "func-1",
  tipo_titular: "FUNCIONARIO" as const,
  id_empresa: "empresa-1",
  perfil: "COLABORADOR" as const,
  id_pdv: "pdv-1",
  id_chave_api: "key-1",
  id_agente: null,
  origem: "MCP" as const,
  correlation_id: "corr-1",
  permitir_outbound_whatsapp: false,
};

beforeEach(() => vi.clearAllMocks());

describe("historico MCP", () => {
  it("limita colaborador ao proprio titular e aplica filtros e paginacao", async () => {
    vi.mocked(prisma.auditoriaMcp.findMany).mockResolvedValue([]);
    vi.mocked(prisma.auditoriaMcp.count).mockResolvedValue(0);
    const de = new Date("2026-01-01T00:00:00Z");
    const ate = new Date("2026-01-31T23:59:59Z");

    await listarHistoricoMcp(contexto, {
      agenteId: "agente-1",
      tool: "crm_leads_list",
      resultado: "SUCESSO",
      de,
      ate,
      pagina: 2,
      porPagina: 20,
    });

    expect(prisma.auditoriaMcp.findMany).toHaveBeenCalledWith({
      where: {
        id_empresa: "empresa-1",
        id_titular: "func-1",
        tipo_titular: "FUNCIONARIO",
        id_agente: "agente-1",
        tool: "crm_leads_list",
        resultado: "SUCESSO",
        criado_em: { gte: de, lte: ate },
      },
      orderBy: [{ criado_em: "desc" }, { id: "desc" }],
      skip: 20,
      take: 20,
    });
    expect(prisma.auditoriaMcp.count).toHaveBeenCalledWith({
      where: expect.objectContaining({ id_titular: "func-1" }),
    });
  });

  it("somente EMPRESA pode consultar a empresa inteira", async () => {
    vi.mocked(prisma.auditoriaMcp.findMany).mockResolvedValue([]);
    vi.mocked(prisma.auditoriaMcp.count).mockResolvedValue(0);

    await expect(listarHistoricoMcp(contexto, { escopo: "empresa" })).rejects.toMatchObject({
      status: 403,
    });

    await listarHistoricoMcp({ ...contexto, perfil: "EMPRESA" }, { escopo: "empresa" });
    expect(prisma.auditoriaMcp.findMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { id_empresa: "empresa-1" } }),
    );
  });
});
