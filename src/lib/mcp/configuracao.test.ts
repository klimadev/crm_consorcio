import { describe, expect, it } from "vitest";
import {
  obterConfiguracaoMcp,
  avaliarExecucaoTool,
} from "@/lib/mcp/configuracao";
import { obterDefinicaoTool } from "@/lib/mcp/catalogo";

describe("configuração MCP", () => {
  it("inicia desligada, sem tools e em shadow", () => {
    expect.hasAssertions();

    expect(obterConfiguracaoMcp({})).toStrictEqual({
      enabled: false,
      mode: "shadow",
      toolsEnabled: new Set(),
    });
  });

  it("intersecta allowlist global, agente, modo e perfil", () => {
    expect.hasAssertions();
    const configuracao = obterConfiguracaoMcp({
      MCP_ENABLED: "true",
      MCP_MODE: "read",
      MCP_TOOLS_ENABLED: "crm_leads_list,crm_lead_create",
    });
    const toolLeitura = obterDefinicaoTool("crm_leads_list")!;
    const toolEscrita = obterDefinicaoTool("crm_lead_create")!;

    expect(avaliarExecucaoTool({
      configuracao,
      tool: toolLeitura,
      perfil: "EMPRESA",
      toolsDoAgente: new Set(["crm_leads_list"]),
    })).toStrictEqual({ permitido: true, exigeAprovacao: false });
    expect(avaliarExecucaoTool({
      configuracao,
      tool: toolEscrita,
      perfil: "EMPRESA",
      toolsDoAgente: new Set(["crm_lead_create"]),
    })).toStrictEqual({ permitido: false, motivo: "READ_ONLY_MODE" });
  });

  it("não exige aprovação por categoria; allowlist, modo e perfil decidem", () => {
    expect.hasAssertions();
    const configuracao = obterConfiguracaoMcp({
      MCP_ENABLED: "true",
      MCP_MODE: "full_write",
      MCP_TOOLS_ENABLED: "crm_lead_delete,crm_parcel_pay,crm_backup_export",
    });

    for (const nome of ["crm_lead_delete", "crm_parcel_pay", "crm_backup_export"]) {
      const resultado = avaliarExecucaoTool({
        configuracao,
        tool: obterDefinicaoTool(nome)!,
        perfil: "EMPRESA",
        toolsDoAgente: new Set([nome]),
      });
      expect(resultado).toStrictEqual({ permitido: true, exigeAprovacao: false });
    }
  });

  it("shadow lista, mas nunca executa domínio", () => {
    expect.hasAssertions();
    const configuracao = obterConfiguracaoMcp({
      MCP_ENABLED: "true",
      MCP_MODE: "shadow",
      MCP_TOOLS_ENABLED: "crm_leads_list",
    });

    expect(avaliarExecucaoTool({
      configuracao,
      tool: obterDefinicaoTool("crm_leads_list")!,
      perfil: "EMPRESA",
      toolsDoAgente: new Set(["crm_leads_list"]),
    })).toStrictEqual({ permitido: false, motivo: "SHADOW_ONLY" });
  });
});
