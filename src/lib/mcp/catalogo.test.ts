import { describe, expect, it } from "vitest";
import type { Perfil } from "@/lib/tipos";
import {
  CATALOGO_MCP,
  listarToolsParaPerfil,
  obterDefinicaoTool,
} from "@/lib/mcp/catalogo";

const TODOS = ["EMPRESA", "GERENTE", "COLABORADOR"] as const;
const EMPRESA_GERENTE = ["EMPRESA", "GERENTE"] as const;
const EMPRESA = ["EMPRESA"] as const;
const COLABORADOR_PROPRIO_PDV = ["COLABORADOR"] as const;

// Transcrição independente da matriz D4: nome, perfis e categoria.
const MATRIZ_D4 = [
  ["crm_leads_list", TODOS, "read"],
  ["crm_lead_get", TODOS, "read"],
  ["crm_leads_sync", TODOS, "read"],
  ["crm_stages_list", TODOS, "read"],
  ["crm_lead_create", TODOS, "write"],
  ["crm_lead_update", TODOS, "write"],
  ["crm_lead_move", TODOS, "write"],
  ["crm_lead_approve", EMPRESA, "write"],
  ["crm_lead_delete", EMPRESA_GERENTE, "destructive"],
  ["crm_lead_transfer_create", COLABORADOR_PROPRIO_PDV, "write"],
  ["crm_lead_transfer_respond", COLABORADOR_PROPRIO_PDV, "write"],
  ["crm_lead_transfer_cancel", COLABORADOR_PROPRIO_PDV, "write"],
  ["crm_leads_redistribute", EMPRESA_GERENTE, "write"],
  ["crm_lead_products_list", TODOS, "read"],
  ["crm_lead_product_attach", TODOS, "write"],
  ["crm_lead_product_update", TODOS, "write"],
  ["crm_lead_product_remove", TODOS, "destructive"],
  ["crm_pendings_list", TODOS, "read"],
  ["crm_lead_pendings_list", TODOS, "read"],
  ["crm_pendings_recalculate", EMPRESA, "write"],
  ["crm_parcels_list", TODOS, "read"],
  ["crm_parcel_plan_generate", EMPRESA_GERENTE, "financial_write"],
  ["crm_parcel_plan_update", EMPRESA_GERENTE, "financial_write"],
  ["crm_parcel_plan_delete", EMPRESA_GERENTE, "destructive"],
  ["crm_parcel_update", EMPRESA_GERENTE, "financial_write"],
  ["crm_parcel_pay", EMPRESA_GERENTE, "financial_write"],
  ["crm_parcel_cancel", EMPRESA_GERENTE, "financial_write"],
  ["crm_parcel_reopen", EMPRESA_GERENTE, "financial_write"],
  ["crm_parcel_delete", EMPRESA_GERENTE, "destructive"],
  ["crm_receipts_summary", EMPRESA, "read"],
  ["crm_receipts_portfolio", EMPRESA, "read"],
  ["crm_goals_list", EMPRESA_GERENTE, "read"],
  ["crm_goal_progress", EMPRESA_GERENTE, "read"],
  ["crm_goals_ranking", EMPRESA_GERENTE, "read"],
  ["crm_goal_create", EMPRESA_GERENTE, "write"],
  ["crm_goal_update", EMPRESA_GERENTE, "write"],
  ["crm_goal_deactivate", EMPRESA_GERENTE, "destructive"],
  ["crm_employees_list", EMPRESA_GERENTE, "read"],
  ["crm_employee_create", EMPRESA_GERENTE, "write"],
  ["crm_employee_update", EMPRESA_GERENTE, "write"],
  ["crm_employee_batch_update", EMPRESA_GERENTE, "write"],
  ["crm_employee_password_change", EMPRESA_GERENTE, "sensitive"],
  ["crm_employee_inactivate", EMPRESA_GERENTE, "destructive"],
  ["crm_pdvs_list", TODOS, "read"],
  ["crm_pdv_create", EMPRESA, "write"],
  ["crm_pdv_update", EMPRESA, "write"],
  ["crm_pdv_delete", EMPRESA, "destructive"],
  ["crm_products_list", TODOS, "read"],
  ["crm_product_get", TODOS, "read"],
  ["crm_product_create", EMPRESA_GERENTE, "write"],
  ["crm_product_update", EMPRESA_GERENTE, "write"],
  ["crm_dashboard_summary", TODOS, "read"],
  ["crm_document_upload", TODOS, "write"],
  ["crm_performance_history", TODOS, "read"],
  ["crm_whatsapp_instances_list", EMPRESA_GERENTE, "read"],
  ["crm_automations_list", EMPRESA_GERENTE, "read"],
  ["crm_automation_schedules_list", EMPRESA_GERENTE, "read"],
  ["crm_chat_conversations_list", TODOS, "read"],
  ["crm_chat_messages_list", TODOS, "read"],
  ["crm_audit_history_list", TODOS, "read"],
  ["crm_agents_list", TODOS, "read"],
  ["crm_premium_insights", TODOS, "read"],
  ["crm_session_context", TODOS, "read"],
  ["crm_api_keys_list", EMPRESA, "read"],
  ["crm_movement_history_list", TODOS, "read"],
  ["crm_backup_export", EMPRESA, "sensitive"],
] as const;

describe("catálogo fechado MCP", () => {
  it("tem exatamente as 66 linhas da D4, na mesma ordem", () => {
    expect(CATALOGO_MCP).toHaveLength(66);
    expect(
      CATALOGO_MCP.map((tool) => [tool.nome, tool.perfisPermitidos, tool.categoria]),
    ).toStrictEqual(MATRIZ_D4);
  });

  it("usa nomes únicos, versão 1, descrições, domínios e categorias válidas", () => {
    const categorias = new Set(["read", "write", "sensitive", "destructive", "financial_write"]);

    expect(new Set(CATALOGO_MCP.map((tool) => tool.nome)).size).toBe(66);
    for (const tool of CATALOGO_MCP) {
      expect(tool.nome).toMatch(/^crm_[a-z0-9]+(?:_[a-z0-9]+)*$/);
      expect(tool.versao).toBe(1);
      expect(tool.descricao.length).toBeGreaterThan(0);
      expect(tool.dominio.length).toBeGreaterThan(0);
      expect(categorias.has(tool.categoria)).toBe(true);
    }
  });

  it("não expõe ferramentas de WhatsApp, autenticação ou desenvolvimento", () => {
    for (const tool of CATALOGO_MCP) {
      expect(tool.nome).not.toMatch(/crm_whatsapp_send|crm_login|logout|internal|dev/i);
    }
  });
});

describe("consulta ao catálogo MCP", () => {
  const nomesPara = (perfil: Perfil) =>
    listarToolsParaPerfil(perfil).map((tool) => tool.nome);

  it("obtém somente definições presentes na allowlist", () => {
    expect(obterDefinicaoTool("crm_parcel_pay")).toMatchObject({
      versao: 1,
      dominio: "financeiro",
      categoria: "financial_write",
      perfisPermitidos: ["EMPRESA", "GERENTE"],
    });
    expect(obterDefinicaoTool("crm_whatsapp_send")).toBeUndefined();
    expect(obterDefinicaoTool("crm_login")).toBeUndefined();
    expect(obterDefinicaoTool("crm_inexistente")).toBeUndefined();
  });

  it("dá à conta EMPRESA e ao funcionário ADMINISTRADOR as mesmas capabilities", () => {
    const contaEmpresa = { tipo: "CONTA_EMPRESA", perfil: "EMPRESA" } as const;
    const funcionarioAdministrador = {
      tipo: "FUNCIONARIO",
      cargo: "ADMINISTRADOR",
      perfil: "EMPRESA",
    } as const;

    const daConta = listarToolsParaPerfil(contaEmpresa.perfil);
    const doAdministrador = listarToolsParaPerfil(funcionarioAdministrador.perfil);

    expect(doAdministrador).toStrictEqual(daConta);
    expect(daConta.map((tool) => tool.nome)).toEqual(
      expect.arrayContaining([
        "crm_lead_approve",
        "crm_pendings_recalculate",
        "crm_pdv_create",
        "crm_backup_export",
      ]),
    );
    expect(daConta.map((tool) => tool.nome)).not.toContain("crm_lead_transfer_create");
  });

  it("inclui capacidades reais de GERENTE e nega as exclusivas de EMPRESA ou COLABORADOR", () => {
    const nomes = nomesPara("GERENTE");

    expect(nomes).toEqual(
      expect.arrayContaining([
        "crm_lead_delete",
        "crm_parcel_pay",
        "crm_goal_create",
        "crm_employee_password_change",
      ]),
    );
    expect(nomes).not.toEqual(
      expect.arrayContaining([
        "crm_lead_approve",
        "crm_pendings_recalculate",
        "crm_lead_transfer_create",
        "crm_pdv_create",
        "crm_backup_export",
      ]),
    );
  });

  it("inclui capacidades reais de COLABORADOR e nega gestão e escrita financeira", () => {
    const nomes = nomesPara("COLABORADOR");

    expect(nomes).toEqual(
      expect.arrayContaining([
        "crm_leads_list",
        "crm_lead_update",
        "crm_lead_transfer_create",
        "crm_lead_transfer_respond",
        "crm_document_upload",
      ]),
    );
    expect(nomes).not.toEqual(
      expect.arrayContaining([
        "crm_lead_delete",
        "crm_parcel_pay",
        "crm_goal_create",
        "crm_employees_list",
        "crm_backup_export",
      ]),
    );
  });

  it("declara as restrições adicionais da D4 como metadados", () => {
    const restricoesEsperadas = [
      ["crm_lead_update", "DATA_VENDA_SOMENTE_EMPRESA"],
      ["crm_lead_transfer_create", "COLABORADOR_PROPRIO_PDV"],
      ["crm_lead_transfer_respond", "COLABORADOR_PROPRIO_PDV"],
      ["crm_lead_transfer_cancel", "COLABORADOR_PROPRIO_PDV"],
      ["crm_goals_list", "ESCOPO_ATUAL"],
      ["crm_goal_progress", "ESCOPO_ATUAL"],
      ["crm_goals_ranking", "ESCOPO_ATUAL"],
      ["crm_goal_create", "GERENTE_PROPRIO_PDV"],
      ["crm_goal_update", "GERENTE_PROPRIO_PDV"],
      ["crm_goal_deactivate", "GERENTE_PROPRIO_PDV"],
      ["crm_employees_list", "CARGO_E_PDV"],
      ["crm_employee_create", "CARGO_E_PDV"],
      ["crm_employee_update", "CARGO_E_PDV"],
      ["crm_employee_batch_update", "CARGO_E_PDV"],
      ["crm_employee_password_change", "CARGO_E_PDV"],
      ["crm_employee_inactivate", "CARGO_E_PDV"],
      ["crm_pdvs_list", "ESCOPO_ATUAL"],
      ["crm_document_upload", "SOMENTE_PDF_BASE64_MAX_10MB"],
      ["crm_backup_export", "BACKUP_SANITIZADO_TEMPORARIO"],
    ] as const;

    for (const [nome, restricao] of restricoesEsperadas) {
      expect(obterDefinicaoTool(nome)?.restricoes).toContain(restricao);
    }
  });
});
