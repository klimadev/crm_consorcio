import "./env";
import { describe, expect, it } from "vitest";
import { z } from "zod/v4";
import { prisma } from "@/lib/prisma";
import { chamarTool, criarHarness, EMPRESA_TESTE, handshake, listarTools } from "./harness";

const RespostaEstagios = z.object({
  estagios: z.array(z.object({ id: z.string(), id_empresa: z.string(), nome: z.string() })),
});

describe("MCP integração — leitura real", () => {
  it("executa crm_stages_list no banco real e audita início/fim", async () => {
    const { adapter } = criarHarness();
    const sessionId = await handshake(adapter);

    expect(await listarTools(adapter, sessionId)).toContain("crm_stages_list");

    const antes = await prisma.auditoriaMcp.count({ where: { tool: "crm_stages_list" } });
    const { isError, dados } = await chamarTool(adapter, sessionId, "crm_stages_list", {});
    expect(isError).toBeUndefined();

    const { estagios } = RespostaEstagios.parse(dados);
    expect(estagios.length).toBeGreaterThan(0);
    expect(estagios.every((estagio) => estagio.id_empresa === EMPRESA_TESTE)).toBe(true);

    const auditoria = await prisma.auditoriaMcp.findMany({
      where: { tool: "crm_stages_list" },
      orderBy: { criado_em: "desc" },
      take: 2,
    });
    expect(auditoria.map((registro) => registro.resultado).sort())
      .toEqual(["INICIADA", "SUCESSO"].sort());
    expect(new Set(auditoria.map((registro) => registro.correlation_id)).size).toBe(1);
    expect(await prisma.auditoriaMcp.count({ where: { tool: "crm_stages_list" } })).toBe(antes + 2);
  });
});
