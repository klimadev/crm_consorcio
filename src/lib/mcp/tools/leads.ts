import { z } from "zod";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import {
  esquemaAnexarProdutoLead,
  esquemaAprovarLead,
  esquemaAtualizarLead,
  esquemaAtualizarProdutoLead,
  esquemaCriarLead,
  esquemaCriarTransferencia,
  esquemaMoverLead,
  esquemaRedistribuirLeadsEmAtendimento,
  esquemaResponderTransferencia,
} from "@/lib/validacoes";
import { leadsOperacoes } from "@/modules/leads/server/operacoes";

const idLead = z.object({ id: z.string().uuid("Lead invalido.").describe("UUID do lead.") }).strict();
const idProdutoLead = z.object({
  id: z.string().uuid("Lead invalido.").describe("UUID do lead."),
  leadProdutoId: z.string().uuid("Produto do lead invalido.").describe("UUID do produto vinculado ao lead."),
}).strict();
const semArgumentos = z.object({}).strict().describe("Esta tool não aceita parâmetros.");

export const schemasLeads = {
  crm_leads_list: semArgumentos,
  crm_lead_get: idLead,
  crm_leads_sync: semArgumentos,
  crm_stages_list: semArgumentos,
  crm_lead_create: esquemaCriarLead.extend({
    id_funcionario: z.string().uuid("Funcionario invalido.").describe("UUID do funcionário responsável; opcional para empresa ou gerente.").optional(),
  }),
  crm_lead_update: esquemaAtualizarLead.extend(idLead.shape),
  crm_lead_move: esquemaMoverLead.extend(idLead.shape),
  crm_lead_approve: esquemaAprovarLead.extend(idLead.shape),
  crm_lead_delete: idLead,
  crm_lead_transfer_create: esquemaCriarTransferencia.extend(idLead.shape),
  crm_lead_transfer_respond: esquemaResponderTransferencia.extend(idLead.shape),
  crm_lead_transfer_cancel: idLead,
  crm_leads_redistribute: esquemaRedistribuirLeadsEmAtendimento,
  crm_lead_products_list: idLead,
  crm_lead_product_attach: esquemaAnexarProdutoLead.extend(idLead.shape),
  crm_lead_product_update: esquemaAtualizarProdutoLead.extend(idProdutoLead.shape),
  crm_lead_product_remove: idProdutoLead,
};

type HandlerLeads = (
  contexto: ContextoOperacao,
  args: unknown,
) => Promise<ResultadoOperacao<unknown>>;

export const handlersLeads = {
  crm_leads_list: (contexto, args) => leadsOperacoes.listar.executar(contexto, args),
  crm_lead_get: (contexto, args) => leadsOperacoes.obter.executar(contexto, args),
  crm_leads_sync: (contexto, args) => leadsOperacoes.sincronizar.executar(contexto, args),
  crm_stages_list: (contexto, args) => leadsOperacoes.listarEstagios.executar(contexto, args),
  crm_lead_create: (contexto, args) => leadsOperacoes.criar.executar(contexto, args),
  crm_lead_update: (contexto, args) => leadsOperacoes.atualizar.executar(contexto, args),
  crm_lead_move: (contexto, args) => leadsOperacoes.mover.executar(contexto, args),
  crm_lead_approve: (contexto, args) => leadsOperacoes.aprovar.executar(contexto, args),
  crm_lead_delete: (contexto, args) => leadsOperacoes.excluir.executar(contexto, args),
  crm_lead_transfer_create: (contexto, args) => leadsOperacoes.criarTransferencia.executar(contexto, args),
  crm_lead_transfer_respond: (contexto, args) => leadsOperacoes.responderTransferencia.executar(contexto, args),
  crm_lead_transfer_cancel: (contexto, args) => leadsOperacoes.cancelarTransferencia.executar(contexto, args),
  crm_leads_redistribute: (contexto, args) => leadsOperacoes.redistribuir.executar(contexto, args),
  crm_lead_products_list: (contexto, args) => leadsOperacoes.listarProdutos.executar(contexto, args),
  crm_lead_product_attach: (contexto, args) => leadsOperacoes.anexarProduto.executar(contexto, args),
  crm_lead_product_update: (contexto, args) => leadsOperacoes.atualizarProduto.executar(contexto, args),
  crm_lead_product_remove: (contexto, args) => leadsOperacoes.removerProduto.executar(contexto, args),
} satisfies Record<keyof typeof schemasLeads, HandlerLeads>;
