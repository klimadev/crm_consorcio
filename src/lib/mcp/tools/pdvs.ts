import { pdvsOperacoes, schemaAtualizarPdv, schemaCriarPdv, schemaIdPdv, schemaListarPdvs } from "@/modules/pdvs/server/operacoes";

export const schemasPdvs = {
  crm_pdvs_list: schemaListarPdvs.describe("Esta tool não aceita parâmetros."),
  crm_pdv_create: schemaCriarPdv,
  crm_pdv_update: schemaAtualizarPdv,
  crm_pdv_delete: schemaIdPdv,
};

export const handlersPdvs = {
  crm_pdvs_list: pdvsOperacoes.listar.executar,
  crm_pdv_create: pdvsOperacoes.criar.executar,
  crm_pdv_update: pdvsOperacoes.atualizar.executar,
  crm_pdv_delete: pdvsOperacoes.excluir.executar,
};
