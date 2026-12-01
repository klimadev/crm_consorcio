import { resumoOperacoes, schemaResumoDashboard } from "@/modules/resumo/server/operacoes";

export const schemasDashboard = { crm_dashboard_summary: schemaResumoDashboard };
export const handlersDashboard = { crm_dashboard_summary: resumoOperacoes.resumo.executar };
