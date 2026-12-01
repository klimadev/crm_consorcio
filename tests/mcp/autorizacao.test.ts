import "./env";
import { describe, expect, it } from "vitest";
import { criarContexto, criarHarness, handshake, listarTools } from "./harness";

describe("MCP integração — autorização", () => {
  it("COLABORADOR não recebe tools restritas a EMPRESA/GERENTE", async () => {
    const { adapter } = criarHarness({
      contexto: criarContexto({
        perfil: "COLABORADOR",
        id_usuario: "51e77f22-2cca-4914-a701-fe57a3c11801",
      }),
    });
    const tools = await listarTools(adapter, await handshake(adapter));

    expect(tools).toContain("crm_leads_list");
    expect(tools).not.toContain("crm_lead_delete");
  });

  it("modo read não registra tools de escrita", async () => {
    const { adapter } = criarHarness({ modo: "read" });
    const tools = await listarTools(adapter, await handshake(adapter));

    expect(tools).toContain("crm_stages_list");
    expect(tools).not.toContain("crm_lead_create");
  });
});
