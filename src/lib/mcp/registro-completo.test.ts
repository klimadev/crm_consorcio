import { describe, expect, it } from "vitest";
import { CATALOGO_MCP } from "@/lib/mcp/catalogo";
import { REGISTRO_MCP } from "@/lib/mcp/registro-completo";

describe("registry MCP completo", () => {
  it("registra as 66 tools com schema e handler, sem envio de WhatsApp", () => {
    expect.hasAssertions();

    expect(Object.keys(REGISTRO_MCP)).toHaveLength(CATALOGO_MCP.length);
    for (const tool of CATALOGO_MCP) {
      expect(REGISTRO_MCP[tool.nome]).toBeDefined();
      expect(REGISTRO_MCP[tool.nome].schema).toBeDefined();
      expect(REGISTRO_MCP[tool.nome].executar).toBeTypeOf("function");
      expect(tool.nome).not.toMatch(/whatsapp_send|evolution|send_message/i);
    }
  });

  it("declara dry-run seguro para toda escrita transacional, exceto exportação", () => {
    for (const tool of CATALOGO_MCP) {
      if (tool.categoria === "read" || tool.nome === "crm_backup_export") continue;
      expect(REGISTRO_MCP[tool.nome].executarDryRun).toBeTypeOf("function");
    }
    expect(REGISTRO_MCP.crm_backup_export.executarDryRun).toBeUndefined();
  });
});
