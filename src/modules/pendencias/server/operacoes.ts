import { z } from "zod";
import type { ResultadoOperacao } from "@/lib/dominio";
import { sessaoDoContexto } from "@/lib/contexto-operacao";
import { whereLeadsPorPerfil } from "@/lib/permissoes";
import { detectarPendenciasDinamicas, detectarPendenciasDinamicasLead } from "@/lib/pendencias-dinamicas";
import { prisma } from "@/lib/prisma";
import { erroInterno, semPermissao } from "@/lib/resultado-operacao";
import { esquemaPaginacaoMcp, paginacaoSolicitada, paginarItens } from "@/lib/mcp/paginacao";

export const schemaListarPendencias = z.object({
  pagina: esquemaPaginacaoMcp.shape.pagina.optional(),
  limite: esquemaPaginacaoMcp.shape.limite.optional(),
  tipo: z.string().trim().min(1).max(80).optional().describe("Filtra por tipo de pendencia (ex.: ESTAGIO_PARADO)."),
  tipos: z.array(z.string().trim().min(1).max(80)).max(20).optional().describe("Filtra por varios tipos de pendencia."),
  gravidade: z.enum(["critica", "alerta", "info"]).optional().describe("Filtra por gravidade derivada do tipo."),
  id_lead: z.string().uuid("Lead invalido.").optional().describe("Filtra por lead."),
  id_funcionario: z.string().uuid("Funcionario invalido.").optional().describe("Filtra leads do funcionario (UUID)."),
  id_pdv: z.string().uuid("PDV invalido.").optional().describe("Filtra leads de funcionarios do PDV (UUID)."),
}).strict().describe("Sem pagina/limite retorna todas (filtradas se informadas); com pagina/limite adiciona total/total_paginas.");
export const schemaPendenciasLead = z.object({ leadId: z.string().min(1, "Lead invalido.").describe("UUID do lead consultado.") }).strict();

export const pendenciasOperacoes = {
  listar: {
    async executar(contexto: Parameters<typeof sessaoDoContexto>[0], entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      try {
        const sessao = sessaoDoContexto(contexto);
        const whereLeads = await whereLeadsPorPerfil(sessao);
        const pendenciasTodas = await detectarPendenciasDinamicas(
          sessao.id_empresa,
          sessao.perfil === "COLABORADOR" ? sessao.id_usuario : undefined,
          whereLeads,
        );
        const parsedFiltros = schemaListarPendencias.safeParse(entrada ?? {});
        const filtros = parsedFiltros.success ? parsedFiltros.data : {};
        const tiposFiltro = filtros.tipos?.length
          ? filtros.tipos
          : (filtros.tipo ? [filtros.tipo] : undefined);
        let pendenciasFiltradas = tiposFiltro
          ? pendenciasTodas.filter((item) => tiposFiltro.includes(item.tipo))
          : pendenciasTodas;
        if (filtros.id_lead) {
          pendenciasFiltradas = pendenciasFiltradas.filter((item) => item.id_lead === filtros.id_lead);
        }
        // Gravidade/funcionario/PDV: resolvidos com o mapa de leads (1 query em lote)
        const mapaFiltro = new Map(pendenciasFiltradas.map((item) => [item.id_lead, item]));
        const precisaMapa = Boolean(filtros.gravidade || filtros.id_funcionario || filtros.id_pdv);
        const leadsFiltro = precisaMapa && mapaFiltro.size > 0
          ? await prisma.lead.findMany({
              where: { id: { in: [...mapaFiltro.keys()] } },
              select: { id: true, id_funcionario: true, funcionario: { select: { id_pdv: true } } },
            })
          : [];
        if (precisaMapa) {
          const porLead = new Map(leadsFiltro.map((l) => [l.id, l]));
          pendenciasFiltradas = pendenciasFiltradas.filter((item) => {
            const lead = porLead.get(item.id_lead);
            if (!lead) return false;
            if (filtros.id_funcionario && lead.id_funcionario !== filtros.id_funcionario) return false;
            if (filtros.id_pdv && lead.funcionario.id_pdv !== filtros.id_pdv) return false;
            if (filtros.gravidade) {
              const criticos = ["DOCUMENTO_APROVACAO_PENDENTE", "PLANO_PAGAMENTO_PENDENTE"];
              const alertas = ["ESTAGIO_PARADO", "APROVACAO_GERENCIA_PENDENTE"];
              const grav = criticos.includes(item.tipo) ? "critica" : alertas.includes(item.tipo) ? "alerta" : "info";
              if (grav !== filtros.gravidade) return false;
            }
            return true;
          });
        }
        const pagina = paginacaoSolicitada(entrada);
        const pendenciasPagina = pendenciasFiltradas;
        const leads = await prisma.lead.findMany({
          where: { id: { in: [...new Set(pendenciasPagina.map((p) => p.id_lead))] } },
          select: {
            id: true, nome: true, telefone: true, valor_consorcio: true,
            funcionario: { select: { id: true, nome: true, pdv: { select: { id: true, nome: true } } } },
          },
        });
        const leadMap = new Map(leads.map((lead) => [lead.id, lead]));
        const enriquecidas = pendenciasPagina.map((p) => ({ ...p, lead: leadMap.get(p.id_lead) ?? null }));
        if (!pagina) return { ok: true, dados: { pendencias: enriquecidas, total: enriquecidas.length } };
        const resultadoPagina = paginarItens(enriquecidas, pagina);
        return { ok: true, dados: {
          pendencias: resultadoPagina.itens,
          total: resultadoPagina.total,
          pagina: resultadoPagina.pagina,
          limite: resultadoPagina.limite,
          total_paginas: resultadoPagina.total_paginas,
          tem_mais: resultadoPagina.tem_mais,
        } };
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
