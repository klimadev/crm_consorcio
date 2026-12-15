import { z } from "zod/v4";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import { sessaoDoContexto } from "@/lib/contexto-operacao";
import { prisma } from "@/lib/prisma";
import { listarAgentes } from "@/modules/agentes/server/operacoes";
import { analisarLeads } from "@/lib/analise-inteligente/engine";
import { listarChavesApi } from "@/lib/mcp/chaves-api";
import { esquemaPaginacaoMcp } from "@/lib/mcp/paginacao";

const semArgs = z.object({}).strict().describe("Esta tool não aceita parâmetros.");
const schemaPremium = z
  .object({
    pagina: esquemaPaginacaoMcp.shape.pagina.optional(),
    limite: esquemaPaginacaoMcp.shape.limite.optional(),
  })
  .strict()
  .describe("Alertas premium; sem pagina/limite retorna todos.");

export const schemasAdmin = {
  crm_agents_list: semArgs,
  crm_premium_insights: schemaPremium,
  crm_session_context: semArgs,
  crm_api_keys_list: semArgs,
};

export const handlersAdmin = {
  crm_agents_list: async (
    contexto: ContextoOperacao,
    _args: unknown,
  ): Promise<ResultadoOperacao<unknown>> => {
    try {
      const resultado = await listarAgentes(contexto);
      if (!resultado.ok) return resultado;
      return { ok: true, dados: resultado.dados };
    } catch {
      return { ok: false, codigo: "ERRO_INTERNO", erro: "Erro ao listar agentes." };
    }
  },

  crm_premium_insights: async (
    contexto: ContextoOperacao,
    args: unknown,
  ): Promise<ResultadoOperacao<unknown>> => {
    const parsed = schemaPremium.safeParse(args ?? {});
    if (!parsed.success) {
      return { ok: false, codigo: "VALIDACAO", erro: "Parâmetros premium inválidos." };
    }
    const sessao = sessaoDoContexto(contexto);
    try {
      const analise = await analisarLeads(sessao.id_empresa);
      const alertas = analise.alerts as unknown[];
      const paginado = parsed.data.pagina !== undefined || parsed.data.limite !== undefined;
      if (!paginado) {
        return { ok: true, dados: { premium: analise.premium, alerts: alertas, metrics: analise.metrics, total: alertas.length } };
      }
      const pagina = parsed.data.pagina ?? 1;
      const limite = parsed.data.limite ?? 20;
      const inicio = (pagina - 1) * limite;
      return {
        ok: true,
        dados: {
          premium: analise.premium,
          metrics: analise.metrics,
          alerts: alertas.slice(inicio, inicio + limite),
          total: alertas.length,
          pagina,
          limite,
          total_paginas: Math.max(1, Math.ceil(alertas.length / limite)),
          tem_mais: inicio + limite < alertas.length,
        },
      };
    } catch {
      return { ok: false, codigo: "ERRO_INTERNO", erro: "Erro na análise premium." };
    }
  },

  crm_session_context: async (
    contexto: ContextoOperacao,
    _args: unknown,
  ): Promise<ResultadoOperacao<unknown>> => {
    const sessao = sessaoDoContexto(contexto);
    try {
      const empresa = await prisma.empresa.findUnique({
        where: { id: sessao.id_empresa },
        select: { id: true, nome: true, premium_liberado: true },
      });
      return {
        ok: true,
        dados: {
          perfil: sessao.perfil,
          id_usuario: sessao.id_usuario,
          id_empresa: sessao.id_empresa,
          id_pdv: sessao.id_pdv,
          tipo_titular: contexto.tipo_titular,
          empresa: empresa
            ? { id: empresa.id, nome: empresa.nome, premium_liberado: empresa.premium_liberado }
            : null,
        },
      };
    } catch {
      return { ok: false, codigo: "ERRO_INTERNO", erro: "Erro ao obter sessão." };
    }
  },

  crm_api_keys_list: async (
    contexto: ContextoOperacao,
    _args: unknown,
  ): Promise<ResultadoOperacao<unknown>> => {
    try {
      const sessao = sessaoDoContexto(contexto);
      const resultado = await listarChavesApi(sessao, { escopo: "empresa" });
      const chaves = (Array.isArray(resultado) ? resultado : []) as Array<Record<string, unknown>>;
      return {
        ok: true,
        dados: {
          chaves: chaves.map((chave) => ({
            id: chave.id,
            nome: chave.nome,
            prefixo: chave.prefixo,
            estado: chave.estado,
            tipo_titular: chave.tipo_titular,
            id_titular: chave.id_titular,
            agente_padrao_id: chave.agente_padrao_id ?? null,
            expira_em: chave.expira_em ?? null,
            ultimo_uso_em: chave.ultimo_uso_em ?? null,
            criado_em: chave.criado_em ?? null,
          })),
          total: chaves.length,
          aviso: "Segredos nunca são retornados; apenas metadados.",
        },
      };
    } catch {
      return { ok: false, codigo: "ERRO_INTERNO", erro: "Erro ao listar chaves de API." };
    }
  },
};
