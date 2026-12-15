import { describe, expect, it } from "vitest";
import { CATALOGO_MCP } from "@/lib/mcp/catalogo";
import { PRESETS_AGENTES } from "@/lib/agentes/presets";

const IDS_ESPERADOS = [
  "crm-completo",
  "exploracao",
  "planejamento",
  "analise-leads",
  "qualificacao",
  "follow-up-comercial",
  "financeiro",
  "gestao-equipe",
  "ux-ui-trends",
  "component-trends",
] as const;

describe("presets de agentes", () => {
  it("oferece os dez perfis operacionais com instruções completas e modos válidos", () => {
    expect(PRESETS_AGENTES.map((preset) => preset.id)).toEqual(IDS_ESPERADOS);

    for (const preset of PRESETS_AGENTES) {
      expect(preset.nome.trim()).not.toBe("");
      expect(preset.descricao.trim()).not.toBe("");
      expect(preset.instrucoes.trim().length).toBeGreaterThanOrEqual(240);
      expect(preset.modeloRecomendado.trim()).not.toBe("");
      expect(["AUTOMATICO", "HANDOFF", "SELECAO"]).toContain(preset.modo);
    }
  });

  it("oferece o preset CRM completo com todas as 66 tools e aprovação para escrita", () => {
    const completo = PRESETS_AGENTES.find((preset) => preset.id === "crm-completo");

    expect(completo?.tools).toHaveLength(66);
    expect(new Set(completo?.tools.map((tool) => tool.nome))).toEqual(
      new Set(CATALOGO_MCP.map((tool) => tool.nome)),
    );
    expect(completo?.autonomia).toEqual({
      read: "AUTONOMA",
      write: "APROVAR",
      sensitive: "APROVAR",
      destructive: "APROVAR",
      financial_write: "APROVAR",
    });
  });

  it("referencia somente tools e versões existentes no catálogo MCP, sem duplicatas", () => {
    const catalogo = new Map(CATALOGO_MCP.map((tool) => [tool.nome, tool.versao]));

    for (const preset of PRESETS_AGENTES) {
      const nomes = preset.tools.map((tool) => tool.nome);
      expect(new Set(nomes).size).toBe(nomes.length);

      for (const tool of preset.tools) {
        expect(catalogo.get(tool.nome)).toBe(tool.versao);
      }
    }
  });

  it("não possui ferramentas de envio de WhatsApp (leitura é permitida)", () => {
    for (const preset of PRESETS_AGENTES) {
      expect(JSON.stringify(preset)).not.toMatch(/whatsapp_send|send_message|evolution/i);
    }
  });

  it("usa aprovação por padrão para escrita e sempre para categorias críticas", () => {
    for (const preset of PRESETS_AGENTES) {
      expect(preset.autonomia).toEqual({
        read: "AUTONOMA",
        write: "APROVAR",
        sensitive: "APROVAR",
        destructive: "APROVAR",
        financial_write: "APROVAR",
      });
    }
  });

  it("declara conectores externos obrigatórios somente para pesquisas de tendências", () => {
    const pesquisa = PRESETS_AGENTES.filter((preset) =>
      ["ux-ui-trends", "component-trends"].includes(preset.id),
    );
    const demais = PRESETS_AGENTES.filter((preset) => !pesquisa.includes(preset));

    expect(pesquisa).toHaveLength(2);
    for (const preset of pesquisa) {
      expect(preset.conectoresExternos?.length).toBeGreaterThan(0);
      for (const conector of preset.conectoresExternos ?? []) {
        expect(conector.obrigatorio).toBe(true);
        expect(conector.nome.trim()).not.toBe("");
        expect(conector.descricao.trim()).not.toBe("");
        expect(conector.capacidades.length).toBeGreaterThan(0);
      }
    }
    for (const preset of demais) {
      expect(preset.conectoresExternos ?? []).toEqual([]);
    }
  });
});
