import { z } from "zod";
import type { ResultadoOperacao } from "@/lib/dominio";
import { sessaoDoContexto } from "@/lib/contexto-operacao";
import { whereLeadsPorPerfil } from "@/lib/permissoes";
import { detectarPendenciasDinamicas, detectarPendenciasDinamicasLead } from "@/lib/pendencias-dinamicas";
import { prisma } from "@/lib/prisma";
import { erroInterno, semPermissao } from "@/lib/resultado-operacao";

export const schemaListarPendencias = z.object({}).strict().describe("Esta tool não aceita parâmetros.");
export const schemaPendenciasLead = z.object({ leadId: z.string().min(1, "Lead invalido.").describe("UUID do lead consultado.") }).strict();

export const pendenciasOperacoes = {
  listar: {
    async executar(contexto: Parameters<typeof sessaoDoContexto>[0], _entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      try {
        const sessao = sessaoDoContexto(contexto);
        const whereLeads = await whereLeadsPorPerfil(sessao);
        const pendencias = await detectarPendenciasDinamicas(
          sessao.id_empresa,
          sessao.perfil === "COLABORADOR" ? sessao.id_usuario : undefined,
          whereLeads,
        );
        const leads = await prisma.lead.findMany({
          where: { id: { in: pendencias.map((p) => p.id_lead) } },
          select: {
            id: true, nome: true, telefone: true, valor_consorcio: true,
            funcionario: { select: { id: true, nome: true, pdv: { select: { id: true, nome: true } } } },
          },
        });
        const leadMap = new Map(leads.map((lead) => [lead.id, lead]));
        return { ok: true, dados: { pendencias: pendencias.map((p) => ({ ...p, lead: leadMap.get(p.id_lead) ?? null })) } };
      } catch {
        return erroInterno("Erro ao buscar pendências.");
      }
    },
  },
  listarPorLead: {
    async executar(contexto: Parameters<typeof sessaoDoContexto>[0], entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      const parsed = schemaPendenciasLead.safeParse(entrada);
      if (!parsed.success) return { ok: false, erro: "Lead obrigatório.", codigo: "VALIDACAO" };
      const sessao = sessaoDoContexto(contexto);
      const whereLeads = await whereLeadsPorPerfil(sessao);
      const lead = await prisma.lead.findFirst({ where: { AND: [{ id: parsed.data.leadId, id_empresa: sessao.id_empresa }, whereLeads] } });
      if (!lead) return { ok: false, erro: "Lead não encontrado.", codigo: "NAO_ENCONTRADO" };
      if (sessao.perfil === "COLABORADOR" && lead.id_funcionario !== sessao.id_usuario) {
        return semPermissao("Você não tem acesso a este lead.");
      }
      const pendencias = await detectarPendenciasDinamicasLead(lead.id);
      return { ok: true, dados: { pendencias } };
    },
  },
  recalcular: {
    async executar(contexto: Parameters<typeof sessaoDoContexto>[0], _entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      if (contexto.perfil !== "EMPRESA") return semPermissao();
      const pendencias = await detectarPendenciasDinamicas(contexto.id_empresa);
      return { ok: true, dados: {
        mensagem: "Detecção de pendências concluída.",
        totalProcessados: pendencias.length,
        pendenciasDetectadas: pendencias.filter((p) => !p.resolvida).length,
      } };
    },
  },
};
