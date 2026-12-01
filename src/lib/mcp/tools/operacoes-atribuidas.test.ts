import { describe, expect, it } from "vitest";
import { handlersPendencias, schemasPendencias } from "./pendencias";
import { handlersMetas, schemasMetas } from "./metas";
import { handlersEquipe, schemasEquipe } from "./equipe";
import { handlersPdvs, schemasPdvs } from "./pdvs";
import { handlersProdutos, schemasProdutos } from "./produtos";
import { handlersDashboard, schemasDashboard } from "./dashboard";

const grupos = [
  [schemasPendencias, handlersPendencias], [schemasMetas, handlersMetas],
  [schemasEquipe, handlersEquipe], [schemasPdvs, handlersPdvs],
  [schemasProdutos, handlersProdutos], [schemasDashboard, handlersDashboard],
] as const;

const esperadas = [
  "crm_pendings_list", "crm_lead_pendings_list", "crm_pendings_recalculate",
  "crm_goals_list", "crm_goal_progress", "crm_goals_ranking", "crm_goal_create", "crm_goal_update", "crm_goal_deactivate",
  "crm_employees_list", "crm_employee_create", "crm_employee_update", "crm_employee_batch_update", "crm_employee_password_change", "crm_employee_inactivate",
  "crm_pdvs_list", "crm_pdv_create", "crm_pdv_update", "crm_pdv_delete",
  "crm_products_list", "crm_product_get", "crm_product_create", "crm_product_update", "crm_dashboard_summary",
];

describe("adapters MCP das operações atribuídas", () => {
  it("expõe schema e handler real para todas as capabilities", () => {
    const schemas = Object.assign({}, ...grupos.map(([schema]) => schema));
    const handlers = Object.assign({}, ...grupos.map(([, handler]) => handler));
    expect(Object.keys(schemas).sort()).toEqual([...esperadas].sort());
    expect(Object.keys(handlers).sort()).toEqual([...esperadas].sort());
    for (const nome of esperadas) {
      expect(schemas[nome]).toHaveProperty("safeParse");
      expect(handlers[nome]).toEqual(expect.any(Function));
      expect(handlers[nome].length).toBe(2);
    }
  });
});
