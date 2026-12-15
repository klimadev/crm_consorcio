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
import { esquemaPaginacaoMcp } from "@/lib/mcp/paginacao";
import { campoPeriodoHumanizado } from "@/lib/mcp/periodo";

const idLead = z.object({ id: z.string().uuid("Lead invalido.").describe("UUID do lead.") }).strict();
const idProdutoLead = z.object({
  id: z.string().uuid("Lead invalido.").describe("UUID do lead."),
  leadProdutoId: z.string().uuid("Produto do lead invalido.").describe("UUID do produto vinculado ao lead."),
}).strict();
const semArgumentos = z.object({}).strict().describe("Esta tool não aceita parâmetros.");
const esquemaListarEstagios = z.object({
  pagina: esquemaPaginacaoMcp.shape.pagina.optional(),
  limite: esquemaPaginacaoMcp.shape.limite.optional(),
}).strict().describe("Sem pagina/limite retorna todos; informados, pagina e devolve total/total_paginas.");

const esquemaListarLeads = z
  .object({
    limite: z.coerce.number().int().positive().optional().default(50),
    pagina: z.coerce.number().int().positive().optional().default(1),
    dias_parados_minimo: z.coerce.number().int().min(0).optional()
      .describe("Filtra leads sem atualização há pelo menos N dias (última atualização, não entrada no estágio), excluindo GANHO/PERDIDO. Para contagens como 'parados há mais de 7 dias' use 7 e cite o campo total."),
    busca: z.string().trim().min(1).max(200).optional().describe("Busca textual por nome ou telefone do lead."),
    id_funcionario: z.string().uuid("Funcionario invalido.").optional().describe("Restringe aos leads de um funcionário (UUID)."),
    id_pdv: z.string().uuid("PDV invalido.").optional().describe("Restringe aos leads de funcionários de um PDV (UUID)."),
    id_estagio: z.string().uuid("Estagio invalido.").optional().describe("Restringe a um estágio do funil (UUID; use crm_stages_list)."),
    tipo_estagio: z.enum(["ABERTO", "GANHO", "PERDIDO"]).optional().describe("Restringe pelo tipo do estágio (ABERTO, GANHO ou PERDIDO)."),
    periodo: campoPeriodoHumanizado.optional(),
    data_inicial: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}/).optional().describe("Somente leads criados a partir desta data (YYYY-MM-DD)."),
    data_final: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}/).optional().describe("Somente leads criados até esta data (YYYY-MM-DD)."),
  })
  .strict()
  .describe("Lista os leads visíveis ao titular com os dados de triagem. Aceita paginação opcional (limite, página) e filtro dias_parados_minimo (leads parados há pelo menos N dias).");

export const schemasLeads = {
  crm_leads_list: esquemaListarLeads,
  crm_lead_get: idLead,
  crm_leads_sync: semArgumentos,
  crm_stages_list: esquemaListarEstagios,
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
