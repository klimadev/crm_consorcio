import {
  equipeOperacoes, schemaAtualizarFuncionarioCompleto, schemaCriarFuncionario,
  schemaInativarFuncionarioCompleto, schemaListarEquipe, schemaLoteFuncionarios,
  schemaSenhaFuncionario,
} from "@/modules/equipe/server/operacoes";

export const schemasEquipe = {
  crm_employees_list: schemaListarEquipe,
  crm_employee_create: schemaCriarFuncionario,
  crm_employee_update: schemaAtualizarFuncionarioCompleto,
  crm_employee_batch_update: schemaLoteFuncionarios,
  crm_employee_password_change: schemaSenhaFuncionario,
  crm_employee_inactivate: schemaInativarFuncionarioCompleto,
};

export const handlersEquipe = {
  crm_employees_list: equipeOperacoes.listar.executar,
  crm_employee_create: equipeOperacoes.criar.executar,
  crm_employee_update: equipeOperacoes.atualizar.executar,
  crm_employee_batch_update: equipeOperacoes.lote.executar,
  crm_employee_password_change: equipeOperacoes.senha.executar,
  crm_employee_inactivate: equipeOperacoes.inativar.executar,
};
