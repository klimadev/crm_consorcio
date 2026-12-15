import { z } from "zod/v4";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import { sessaoDoContexto } from "@/lib/contexto-operacao";
import { prisma } from "@/lib/prisma";
import { obterSnapshotConversas, obterSnapshotMensagens } from "@/lib/whatsapp-chat-realtime";
import { esquemaPaginacaoMcp } from "@/lib/mcp/paginacao";

/**
 * Leitura de WhatsApp para o agente (somente consulta).
 * Nenhuma destas tools envia mensagem, conecta instância ou altera automação —
 * o hard-block de outbound continua valendo para o MCP.
 */

const semArgs = z.object({}).strict().describe("Esta tool não aceita parâmetros.");

const schemaAgendamentos = z
  .object({
    status: z
      .string()
      .trim()
      .max(40)
      .optional()
      .describe("Status do agendamento (ex.: PENDENTE, FALHA, ENVIADO)."),
    id_lead: z.string().uuid("Lead invalido.").optional().describe("Filtra por lead."),
    id_automacao: z.string().uuid("Automacao invalida.").optional().describe("Filtra por automação."),
    pagina: esquemaPaginacaoMcp.shape.pagina.optional(),
    limite: esquemaPaginacaoMcp.shape.limite.optional(),
  })
  .strict()
  .describe("Agendamentos de automações de WhatsApp.");

const schemaConversas = z
  .object({
    busca: z.string().trim().max(200).optional().describe("Busca por nome/telefone do lead."),
    apenas_nao_lidas: z.boolean().optional().describe("Somente conversas com não lidas."),
    cursor: z.string().trim().max(200).optional().describe("Cursor da página anterior (ultima mensagem)."),
    limite: z.coerce.number().int().min(1).max(50).optional().describe("Conversas por página, até 50."),
  })
  .strict()
  .describe("Conversas de WhatsApp no escopo do titular.");

const schemaMensagens = z
  .object({ id_lead: z.string().uuid("Lead invalido.").describe("UUID do lead da conversa.") })
  .strict()
  .describe("Mensagens da conversa de um lead.");

export const schemasWhatsapp = {
  crm_whatsapp_instances_list: semArgs,
  crm_automations_list: semArgs,
  crm_automation_schedules_list: schemaAgendamentos,
  crm_chat_conversations_list: schemaConversas,
  crm_chat_messages_list: schemaMensagens,
};

const PAGINA_PADRAO = 20;

export const handlersWhatsapp = {
  crm_whatsapp_instances_list: async (
    contexto: ContextoOperacao,
    _args: unknown,
  ): Promise<ResultadoOperacao<unknown>> => {
    const sessao = sessaoDoContexto(contexto);
    try {
      const instancias = await prisma.whatsappInstancia.findMany({
        where: { id_empresa: sessao.id_empresa },
        select: {
          id: true,
          nome: true,
          instance_name: true,
          status: true,
          phone: true,
          profile_name: true,
          criado_em: true,
          atualizado_em: true,
          _count: { select: { mensagens: true } },
        },
        orderBy: { nome: "asc" },
      });
      // Status vivo: enriquece com a Evolution (mesma fonte de /api/whatsapp/stats),
      // sem nunca derrubar a leitura se a API externa estiver fora.
      const apiMap = new Map<string, Record<string, unknown>>();
      try {
        const base = (process.env.EVOLUTION_API_URL ?? "http://localhost:8080").replace(/\/$/, "");
        const res = await fetch(`${base}/instance/fetchInstances`, {
          method: "GET",
          headers: { "Content-Type": "application/json", apikey: process.env.EVOLUTION_API_KEY ?? "" },
          signal: AbortSignal.timeout(5000),
        });
        if (res.ok) {
          const json = (await res.json()) as { instances?: Array<Record<string, unknown>> };
          for (const inst of json.instances ?? []) {
            if (typeof inst.name === "string") apiMap.set(inst.name, inst);
          }
        }
      } catch { /* banco continua sendo a fonte */ }
      const enriquecidas = instancias.map(({ _count, ...resto }) => {
        const viva = apiMap.get(resto.instance_name);
        const statusVivo = viva ? String(viva.connectionStatus ?? resto.status) : resto.status;
        return {
          ...resto,
          status: statusVivo,
          status_banco: resto.status,
          status_vivo_disponivel: Boolean(viva),
          total_mensagens: _count.mensagens,
        };
      });
      return {
        ok: true,
        dados: {
          instancias: enriquecidas,
          total: enriquecidas.length,
          ativas: enriquecidas.filter((i) => i.status === "open" || i.status === "connected").length,
        },
      };
    } catch {
      return { ok: false, codigo: "ERRO_INTERNO", erro: "Erro ao listar instâncias de WhatsApp." };
    }
  },

  crm_automations_list: async (
    contexto: ContextoOperacao,
    _args: unknown,
  ): Promise<ResultadoOperacao<unknown>> => {
    const sessao = sessaoDoContexto(contexto);
    try {
      const automacoes = await prisma.whatsappAutomacao.findMany({
        where: { id_empresa: sessao.id_empresa, deleted_at: null },
        include: { etapas: { orderBy: { ordem: "asc" } } },
        orderBy: { criado_em: "desc" },
      });
      return { ok: true, dados: { automacoes, total: automacoes.length } };
    } catch {
      return { ok: false, codigo: "ERRO_INTERNO", erro: "Erro ao listar automações." };
    }
  },

  crm_automation_schedules_list: async (
    contexto: ContextoOperacao,
    args: unknown,
  ): Promise<ResultadoOperacao<unknown>> => {
    const parsed = schemaAgendamentos.safeParse(args ?? {});
    if (!parsed.success) {
      return { ok: false, codigo: "VALIDACAO", erro: "Parâmetros de agendamento inválidos." };
    }
    const sessao = sessaoDoContexto(contexto);
    try {
      const where: Record<string, unknown> = { id_empresa: sessao.id_empresa };
      if (parsed.data.status) where.status = parsed.data.status;
      if (parsed.data.id_lead) where.id_lead = parsed.data.id_lead;
      if (parsed.data.id_automacao) where.id_whatsapp_automacao = parsed.data.id_automacao;

      const pagina = parsed.data.pagina ?? 1;
      const limite = parsed.data.limite ?? PAGINA_PADRAO;
      const paginado = parsed.data.pagina !== undefined || parsed.data.limite !== undefined;
      const [total, agendamentos] = await Promise.all([
        prisma.whatsappAutomacaoAgendamento.count({ where: where as never }),
        prisma.whatsappAutomacaoAgendamento.findMany({
          where: where as never,
          orderBy: [{ agendado_para: "asc" }],
          ...(paginado ? { skip: (pagina - 1) * limite, take: limite } : {}),
          include: {
            automacao: { select: { id: true, evento: true, status: true } },
            etapa: { select: { id: true, ordem: true } },
          },
        }),
      ]);
      return {
        ok: true,
        dados: {
          agendamentos,
          total,
          ...(paginado
            ? {
                pagina,
                limite,
                total_paginas: Math.max(1, Math.ceil(total / limite)),
                tem_mais: pagina * limite < total,
              }
            : {}),
        },
      };
    } catch {
      return { ok: false, codigo: "ERRO_INTERNO", erro: "Erro ao listar agendamentos." };
    }
  },

  crm_chat_conversations_list: async (
    contexto: ContextoOperacao,
    args: unknown,
  ): Promise<ResultadoOperacao<unknown>> => {
    const parsed = schemaConversas.safeParse(args ?? {});
    if (!parsed.success) {
      return { ok: false, codigo: "VALIDACAO", erro: "Parâmetros de conversa inválidos." };
    }
    const sessao = sessaoDoContexto(contexto);
    try {
      const snapshot = await obterSnapshotConversas(sessao, {
        busca: parsed.data.busca ?? "",
        cursor: parsed.data.cursor ?? null,
        limite: parsed.data.limite ?? 30,
        naoLidas: parsed.data.apenas_nao_lidas ?? false,
      });
      return { ok: true, dados: snapshot };
    } catch {
      return { ok: false, codigo: "ERRO_INTERNO", erro: "Erro ao listar conversas." };
    }
  },

  crm_chat_messages_list: async (
    contexto: ContextoOperacao,
    args: unknown,
  ): Promise<ResultadoOperacao<unknown>> => {
    const parsed = schemaMensagens.safeParse(args ?? {});
    if (!parsed.success) {
      return { ok: false, codigo: "VALIDACAO", erro: "Lead inválido." };
    }
    const sessao = sessaoDoContexto(contexto);
    try {
      const snapshot = await obterSnapshotMensagens(sessao, parsed.data.id_lead);
      return { ok: true, dados: snapshot };
    } catch (erro) {
      const mensagem = erro instanceof Error ? erro.message : "Erro ao listar mensagens.";
      return { ok: false, codigo: "NAO_ENCONTRADO", erro: mensagem };
    }
  },
};

