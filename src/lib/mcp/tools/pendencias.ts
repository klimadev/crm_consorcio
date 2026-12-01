import { pendenciasOperacoes, schemaListarPendencias, schemaPendenciasLead } from "@/modules/pendencias/server/operacoes";

export const schemasPendencias = {
  crm_pendings_list: schemaListarPendencias,
  crm_lead_pendings_list: schemaPendenciasLead,
  crm_pendings_recalculate: schemaListarPendencias,
};

export const handlersPendencias = {
  crm_pendings_list: pendenciasOperacoes.listar.executar,
  crm_lead_pendings_list: pendenciasOperacoes.listarPorLead.executar,
  crm_pendings_recalculate: pendenciasOperacoes.recalcular.executar,
};
