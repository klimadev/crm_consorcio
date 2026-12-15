import { comporRegistroMcp } from "@/lib/mcp/registro";
import { handlersLeads, schemasLeads } from "@/lib/mcp/tools/leads";
import { handlersFinanceiro, schemasFinanceiro } from "@/lib/mcp/tools/financeiro";
import { handlersPendencias, schemasPendencias } from "@/lib/mcp/tools/pendencias";
import { handlersMetas, schemasMetas } from "@/lib/mcp/tools/metas";
import { handlersEquipe, schemasEquipe } from "@/lib/mcp/tools/equipe";
import { handlersPdvs, schemasPdvs } from "@/lib/mcp/tools/pdvs";
import { handlersProdutos, schemasProdutos } from "@/lib/mcp/tools/produtos";
import { handlersDashboard, schemasDashboard } from "@/lib/mcp/tools/dashboard";
import { handlersDocumentos, schemasDocumentos } from "@/lib/mcp/tools/documentos";
import { handlersBackup, schemasBackup } from "@/lib/mcp/tools/backup";
import { handlersDesempenho, schemasDesempenho } from "@/lib/mcp/tools/desempenho";
import { handlersWhatsapp, schemasWhatsapp } from "@/lib/mcp/tools/whatsapp";
import { handlersAuditoria, schemasAuditoria } from "@/lib/mcp/tools/auditoria";
import { handlersAdmin, schemasAdmin } from "@/lib/mcp/tools/admin";
import { handlersHistorico, schemasHistorico } from "@/lib/mcp/tools/historico";

export const REGISTRO_MCP = comporRegistroMcp([
  {
    schemas: schemasLeads,
    handlers: handlersLeads,
    dryRun: [
      "crm_lead_create",
      "crm_lead_update",
      "crm_lead_move",
      "crm_lead_approve",
      "crm_lead_delete",
      "crm_lead_transfer_create",
      "crm_lead_transfer_respond",
      "crm_lead_transfer_cancel",
      "crm_leads_redistribute",
      "crm_lead_product_attach",
      "crm_lead_product_update",
      "crm_lead_product_remove",
    ],
  },
  {
    schemas: schemasFinanceiro,
    handlers: handlersFinanceiro,
    dryRun: [
      "crm_parcel_plan_generate",
      "crm_parcel_plan_update",
      "crm_parcel_plan_delete",
      "crm_parcel_update",
      "crm_parcel_pay",
      "crm_parcel_cancel",
      "crm_parcel_reopen",
      "crm_parcel_delete",
    ],
  },
  {
    schemas: schemasPendencias,
    handlers: handlersPendencias,
    dryRun: ["crm_pendings_recalculate"],
  },
  {
    schemas: schemasMetas,
    handlers: handlersMetas,
    dryRun: ["crm_goal_create", "crm_goal_update", "crm_goal_deactivate"],
  },
  {
    schemas: schemasEquipe,
    handlers: handlersEquipe,
    dryRun: [
      "crm_employee_create",
      "crm_employee_update",
      "crm_employee_batch_update",
      "crm_employee_password_change",
      "crm_employee_inactivate",
    ],
  },
  {
    schemas: schemasPdvs,
    handlers: handlersPdvs,
    dryRun: ["crm_pdv_create", "crm_pdv_update", "crm_pdv_delete"],
  },
  {
    schemas: schemasProdutos,
    handlers: handlersProdutos,
    dryRun: ["crm_product_create", "crm_product_update"],
  },
  { schemas: schemasDashboard, handlers: handlersDashboard },
  {
    schemas: schemasDocumentos,
    handlers: handlersDocumentos,
    dryRun: ["crm_document_upload"],
  },
  // Exportação exige criar um arquivo real; o registry a rejeita explicitamente.
  { schemas: schemasBackup, handlers: handlersBackup },
  { schemas: schemasDesempenho, handlers: handlersDesempenho },
  { schemas: schemasWhatsapp, handlers: handlersWhatsapp },
  { schemas: schemasAuditoria, handlers: handlersAuditoria },
  { schemas: schemasAdmin, handlers: handlersAdmin },
  { schemas: schemasHistorico, handlers: handlersHistorico },
], true);
