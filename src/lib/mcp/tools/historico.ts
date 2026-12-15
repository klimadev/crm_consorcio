import { z } from "zod/v4";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import { sessaoDoContexto } from "@/lib/contexto-operacao";
import { prisma } from "@/lib/prisma";
import { whereLeadsPorPerfil } from "@/lib/permissoes";
import { esquemaPaginacaoMcp } from "@/lib/mcp/paginacao";
import { campoPeriodoHumanizado, resolverFaixaPeriodo } from "@/lib/mcp/periodo";

const schemaHistorico = z
  .object({
    id_lead: z.string().uuid("Lead invalido.").optional().describe("Filtra por lead."),
    id_parcela: z.string().uuid("Parcela invalida.").optional().describe("Filtra por parcela."),
    tipo: z.string().trim().min(1).max(60).optional().describe("Tipo do evento (LEAD_MOVER, LEAD_APROVAR, LEAD_CRIAR, PARCELA_PAGAR, PARCELA_CANCELAR, PARCELA_REABRIR, PARCELA_ATUALIZAR)."),
    periodo: campoPeriodoHumanizado.optional(),
    data_inicial: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}/).optional().describe("Data inicial ISO."),
    data_final: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}/).optional().describe("Data final ISO."),
    pagina: esquemaPaginacaoMcp.shape.pagina.optional(),
    limite: esquemaPaginacaoMcp.shape.limite.optional(),
  })
  .strict()
  .describe("Histórico de movimentações registradas (a partir da implantação).");

export const schemasHistorico = { crm_movement_history_list: schemaHistorico };

export const handlersHistorico = {
  crm_movement_history_list: async (
    contexto: ContextoOperacao,
    args: unknown,
  ): Promise<ResultadoOperacao<unknown>> => {
    const parsed = schemaHistorico.safeParse(args ?? {});
    if (!parsed.success) {
      return { ok: false, codigo: "VALIDACAO", erro: "Parâmetros de histórico inválidos." };
    }
    const sessao = sessaoDoContexto(contexto);
    try {
      const whereLeads = await whereLeadsPorPerfil(sessao);
      // Escopo: eventos de leads visíveis ao titular (+ parcelas desses leads).
      // Para EMPRESA whereLeads = {id_empresa}; GERENTE/COLABORADOR restringem por funcionario/pdv.
      const where: Record<string, unknown> = { id_empresa: sessao.id_empresa };
      if (sessao.perfil !== "EMPRESA") {
        where.OR = [
          { lead: whereLeads },
          { lead: null, parcela: { lead: whereLeads } },
        ];
      }
      if (parsed.data.id_lead) where.id_lead = parsed.data.id_lead;
      if (parsed.data.id_parcela) where.id_parcela = parsed.data.id_parcela;
      if (parsed.data.tipo) where.tipo = parsed.data.tipo;
      const faixa = resolverFaixaPeriodo({
        periodo: parsed.data.periodo,
        data_inicial: parsed.data.data_inicial,
        data_final: parsed.data.data_final,
      });
      if (faixa.erro) return { ok: false, codigo: "VALIDACAO", erro: faixa.erro };
      if (faixa.faixa) {
        where.criado_em = {
          ...(parsed.data.periodo || parsed.data.data_inicial ? { gte: faixa.faixa.inicio } : {}),
          ...(parsed.data.periodo || parsed.data.data_final ? { lte: faixa.faixa.fim } : {}),
        };
      }
      const pagina = parsed.data.pagina ?? 1;
      const limite = parsed.data.limite ?? 20;
      const paginado = parsed.data.pagina !== undefined || parsed.data.limite !== undefined;
      const [total, eventos] = await Promise.all([
        prisma.historicoMovimentacao.count({ where: where as never }),
        prisma.historicoMovimentacao.findMany({
          where: where as never,
          orderBy: [{ criado_em: "desc" }],
          ...(paginado ? { skip: (pagina - 1) * limite, take: limite } : { take: 500 }),
          include: {
            lead: { select: { id: true, nome: true } },
            parcela: { select: { id: true, numero_parcela: true, status: true } },
          },
        }),
      ]);
      return {
        ok: true,
        dados: {
          eventos,
          total,
          cobertura_desde: eventos.length ? (eventos[eventos.length - 1]?.criado_em ?? null) : null,
          aviso: "Histórico registrado a partir da implantação; eventos anteriores não existem no banco.",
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
      return { ok: false, codigo: "ERRO_INTERNO", erro: "Erro ao consultar histórico." };
    }
  },
};
