import "./env";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  chamarTool,
  criarHarness,
  EMPRESA_TESTE,
  ESTAGIO_NOVO_LEAD,
  FUNCIONARIO_TESTE,
  handshake,
} from "./harness";

describe("MCP integração — escrita real", () => {
  it("cria lead, audita e não duplica com a mesma chave de idempotência", async () => {
    const { adapter } = criarHarness();
    const sessionId = await handshake(adapter);
    const nome = `Lead Integração ${randomUUID().slice(0, 8)}`;
    const argumentos = {
      nome,
      telefone: "51999998888",
      valor_consorcio: 12_000,
      id_estagio: ESTAGIO_NOVO_LEAD,
      id_funcionario: FUNCIONARIO_TESTE,
      chave_idempotencia: randomUUID(),
    };

    const primeira = await chamarTool(adapter, sessionId, "crm_lead_create", argumentos);
    expect(primeira.isError).toBeUndefined();

    const criados = await prisma.lead.findMany({ where: { nome } });
    expect(criados).toHaveLength(1);
    expect(criados[0]?.id_empresa).toBe(EMPRESA_TESTE);

    const segunda = await chamarTool(adapter, sessionId, "crm_lead_create", argumentos);
    expect(segunda.isError).toBeUndefined();
    expect(await prisma.lead.count({ where: { nome } })).toBe(1);

    const auditoria = await prisma.auditoriaMcp.findMany({
      where: { tool: "crm_lead_create" },
      orderBy: { criado_em: "desc" },
      take: 1,
    });
    expect(auditoria[0]?.resultado).toBe("SUCESSO");
  });
});
