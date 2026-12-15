import { z } from "zod";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import { prisma } from "@/lib/prisma";
import { calcularProgresso, calcularRanking } from "@/modules/metas/lib/calculator";
import { calcularDatasSemana } from "@/modules/metas/lib/dates";
import type { Meta, RankingItem } from "@/modules/metas/types";
import { mensagemErroValidacao } from "@/lib/validacoes";
import { conflito, erroInterno, naoEncontrado, semPermissao, validacao } from "@/lib/resultado-operacao";
import { esquemaPaginacaoMcp, metadadosPaginacao, paginacaoSolicitada, parametrosPaginacao } from "@/lib/mcp/paginacao";

export const schemaListarMetas = z.object({
  id_equipe: z.string().min(1, "Equipe invalida.").optional().describe("UUID da equipe; vazio usa o escopo atual."),
  mes_referencia: z.string().regex(/^\d{4}-\d{2}$/, "Formato YYYY-MM").optional().describe("Mês de referência em YYYY-MM."),
  ativo: z.enum(["true", "false"]).optional().describe("Filtra metas ativas ou inativas."),
  pagina: esquemaPaginacaoMcp.shape.pagina.optional(),
  limite: esquemaPaginacaoMcp.shape.limite.optional(),
}).strict();
export const schemaIdMeta = z.object({ id: z.string().min(1, "Meta invalida.").describe("UUID da meta.") }).strict();
export const schemaCriarMeta = z.object({
  id_equipe: z.string().min(1, "Equipe invalida.").describe("UUID da equipe da meta."),
  tipo_meta: z.enum(["VALOR", "VOLUME"]).describe("Indicador medido: valor financeiro ou volume."),
  origem: z.enum(["PAGAMENTOS", "FECHADOS"]).default("PAGAMENTOS").describe("Origem dos resultados considerados."),
  alvo: z.coerce.number().positive("O alvo deve ser maior que zero.").describe("Valor ou volume alvo."),
  semana: z.coerce.number().int().min(1).max(4).describe("Semana do mês, de 1 a 4."),
  mes_referencia: z.string().regex(/^\d{4}-\d{2}$/, "Formato YYYY-MM inválido.").describe("Mês de referência em YYYY-MM."),
  titulo: z.string().trim().min(2, "Informe um título.").max(80, "Título muito longo.").optional().describe("Título exibido para a meta."),
}).strict().refine((d) => !(d.origem === "PAGAMENTOS" && d.tipo_meta !== "VALOR"), { message: "Pagamentos só podem ser medidos por valor (VALOR)." });
export const schemaEditarMeta = z.object({
  titulo: z.string().trim().min(2, "Informe um título.").max(80, "Título muito longo.").optional().describe("Título exibido para a meta."),
  tipo_meta: z.enum(["VALOR", "VOLUME"]).optional().describe("Indicador medido."),
  origem: z.enum(["PAGAMENTOS", "FECHADOS"]).optional().describe("Origem dos resultados."),
  alvo: z.coerce.number().positive("O alvo deve ser maior que zero.").optional().describe("Valor ou volume alvo."),
  semana: z.coerce.number().int().min(1).max(4).optional().describe("Semana do mês, de 1 a 4."),
  mes_referencia: z.string().regex(/^\d{4}-\d{2}$/, "Formato YYYY-MM inválido.").optional().describe("Mês de referência em YYYY-MM."),
  id_equipe: z.string().min(1, "Equipe invalida.").optional().describe("UUID da equipe."),
}).strict().refine((d) => Object.keys(d).length > 0, { message: "Informe ao menos um campo para atualizar." });
export const schemaRankingMetas = z.object({
  mes_referencia: z.string().regex(/^\d{4}-\d{2}$/, "Formato YYYY-MM inválido.").optional().describe("Mês de referência em YYYY-MM."),
  id_equipe: z.string().min(1, "Equipe invalida.").optional().describe("UUID da equipe."),
  pagina: esquemaPaginacaoMcp.shape.pagina.optional(),
  limite: esquemaPaginacaoMcp.shape.limite.optional(),
}).strict();

function invalido<T>(parsed: { success: false; error: z.ZodError }): ResultadoOperacao<T> {
  return validacao(mensagemErroValidacao(parsed.error));
}

type MetaNovaRow = {
  id: string; id_empresa: string; titulo: string; tipo_meta: string; origem: string; alvo: number;
  semana: number | null; mes_referencia: string | null; data_inicio: Date; data_fim: Date; ativo: boolean;
  id_equipe: string | null; equipe: { id: string; nome: string } | null; criado_em: Date; atualizado_em: Date;
};

async function serializarMetaNova(row: MetaNovaRow): Promise<Meta> {
  let progresso = null;
  if (row.ativo) {
    const dataInicio = new Date(row.data_inicio);
    const dataFim = new Date(row.data_fim);
    const dadosProgresso = { id_meta: row.id, alvo: row.alvo, tipo_meta: row.tipo_meta as "VALOR" | "VOLUME", origem: row.origem as "PAGAMENTOS" | "FECHADOS", data_fim: row.data_fim };
    if (row.origem === "PAGAMENTOS") {
      const pagamentos = await prisma.parcela.aggregate({
        where: { id_empresa: row.id_empresa, status: "PAGA", data_pagamento: { gte: dataInicio, lte: dataFim }, lead: row.id_equipe ? { funcionario: { id_pdv: row.id_equipe } } : undefined },
        _sum: { valor: true },
      });
      progresso = calcularProgresso(dadosProgresso, [{ valor: pagamentos._sum.valor ?? 0 }]);
    } else {
      const leadsFechados = await prisma.lead.findMany({
        where: { id_empresa: row.id_empresa, aprovado_em: { gte: dataInicio, lte: dataFim }, ...(row.id_equipe ? { funcionario: { id_pdv: row.id_equipe } } : {}) },
        select: { id: true, valor_consorcio: true },
      });
      progresso = calcularProgresso(dadosProgresso, undefined, leadsFechados);
    }
  }
  return {
    id: row.id, id_empresa: row.id_empresa, titulo: row.titulo,
    tipo_meta: row.tipo_meta as "VALOR" | "VOLUME", origem: row.origem as "PAGAMENTOS" | "FECHADOS",
    alvo: row.alvo, semana: row.semana, mes_referencia: row.mes_referencia,
    data_inicio: row.data_inicio.toISOString(), data_fim: row.data_fim.toISOString(), ativo: row.ativo,
    id_equipe: row.id_equipe, criado_em: row.criado_em.toISOString(), atualizado_em: row.atualizado_em.toISOString(),
    equipe: row.equipe ? { id: row.equipe.id, nome: row.equipe.nome } : null, progresso,
  };
}

function escopoGerente(contexto: ContextoOperacao, idEquipe?: string | null) {
  return contexto.perfil !== "GERENTE" || (Boolean(contexto.id_pdv) && (!idEquipe || idEquipe === contexto.id_pdv));
}

export const metasOperacoes = {
  listar: {
    async executar(contexto: ContextoOperacao, entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      if (contexto.perfil === "COLABORADOR") return semPermissao();
      const parsed = schemaListarMetas.safeParse(entrada);
      if (!parsed.success) return validacao("Parâmetros de busca inválidos.");
      if (!escopoGerente(contexto, parsed.data.id_equipe)) return semPermissao();
      try {
        const filtroAcesso = contexto.perfil === "EMPRESA" ? undefined : contexto.id_pdv;
        const where = {
          id_empresa: contexto.id_empresa,
          ...(parsed.data.ativo !== undefined ? { ativo: parsed.data.ativo === "true" } : { ativo: true }),
          ...(parsed.data.id_equipe ? { id_equipe: parsed.data.id_equipe } : {}),
          ...(parsed.data.mes_referencia ? { mes_referencia: parsed.data.mes_referencia } : {}),
          ...(filtroAcesso ? { id_equipe: filtroAcesso } : {}),
        };
        const pagina = paginacaoSolicitada(entrada);
        const orderBy = [{ mes_referencia: "desc" }, { semana: "asc" }, { criado_em: "desc" }] as const;
        if (!pagina) {
          const rows = await prisma.metaNova.findMany({ where, include: { equipe: { select: { id: true, nome: true } } }, orderBy });
          return { ok: true, dados: { metas: await Promise.all(rows.map(serializarMetaNova)), total: rows.length } };
        }
        const [total, rows] = await Promise.all([
          prisma.metaNova.count({ where }),
          prisma.metaNova.findMany({ where, include: { equipe: { select: { id: true, nome: true } } }, orderBy, ...parametrosPaginacao(pagina) }),
        ]);
        return { ok: true, dados: { metas: await Promise.all(rows.map(serializarMetaNova)), ...metadadosPaginacao(pagina, total) } };
      } catch { return erroInterno("Erro ao listar metas."); }
    },
  },
  criar: {
    async executar(contexto: ContextoOperacao, entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      if (contexto.perfil === "COLABORADOR") return semPermissao();
      const parsed = schemaCriarMeta.safeParse(entrada);
      if (!parsed.success) return invalido(parsed);
      const payload = parsed.data;
      if (!escopoGerente(contexto, payload.id_equipe)) return semPermissao();
      const equipe = await prisma.pdv.findFirst({ where: { id: payload.id_equipe, id_empresa: contexto.id_empresa }, select: { id: true, nome: true } });
      if (!equipe) return validacao("Equipe não encontrada.");
      const { data_inicio, data_fim } = calcularDatasSemana(payload.semana, payload.mes_referencia);
      try {
        const meta = await prisma.metaNova.create({
          data: { id_empresa: contexto.id_empresa, id_equipe: payload.id_equipe, titulo: payload.titulo?.trim() || `Meta S${payload.semana} - ${payload.mes_referencia}`, tipo_meta: payload.tipo_meta, origem: payload.origem, alvo: payload.alvo, semana: payload.semana, mes_referencia: payload.mes_referencia, data_inicio, data_fim, ativo: true },
          include: { equipe: { select: { id: true, nome: true } } },
        });
        return { ok: true, dados: { meta: await serializarMetaNova(meta) } };
      } catch { return erroInterno("Erro ao criar meta."); }
    },
  },
  atualizar: {
    async executar(contexto: ContextoOperacao, entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      const parsedId = schemaIdMeta.passthrough().safeParse(entrada);
      if (!parsedId.success) return validacao("Meta obrigatória.");
      const { id, ...entradaMeta } = parsedId.data;
      const metaAtual = await prisma.metaNova.findFirst({ where: { id, id_empresa: contexto.id_empresa }, include: { equipe: { select: { id: true, nome: true } } } });
      if (!metaAtual) return naoEncontrado("Meta não encontrada.");
      if (contexto.perfil === "COLABORADOR" || !escopoGerente(contexto, metaAtual.id_equipe)) return semPermissao();
      const parsed = schemaEditarMeta.safeParse(entradaMeta);
      if (!parsed.success) return invalido(parsed);
      const payload = parsed.data;
      if (!escopoGerente(contexto, payload.id_equipe)) return semPermissao();
      const semanaNova = payload.semana ?? metaAtual.semana;
      const mesNova = payload.mes_referencia ?? metaAtual.mes_referencia;
      const equipeNova = payload.id_equipe ?? metaAtual.id_equipe;
      if (payload.id_equipe !== undefined) {
        const equipe = await prisma.pdv.findFirst({ where: { id: payload.id_equipe, id_empresa: contexto.id_empresa }, select: { id: true } });
        if (!equipe) return validacao("Equipe não encontrada.");
      }
      if (payload.semana || payload.mes_referencia || payload.id_equipe) {
        const conflitoMeta = await prisma.metaNova.findFirst({ where: { id_empresa: contexto.id_empresa, id_equipe: equipeNova, mes_referencia: mesNova, semana: semanaNova, ativo: true, id: { not: id } } });
        if (conflitoMeta) return conflito("Já existe uma meta ativa para esta equipe nesta semana.");
      }
      try {
        const updateData: Partial<Meta> = {};
        if (payload.titulo !== undefined) updateData.titulo = payload.titulo;
        if (payload.tipo_meta !== undefined) updateData.tipo_meta = payload.tipo_meta;
        if (payload.origem !== undefined) updateData.origem = payload.origem;
        if (payload.alvo !== undefined) updateData.alvo = payload.alvo;
        if (payload.id_equipe !== undefined) updateData.id_equipe = payload.id_equipe;
        if (payload.semana !== undefined || payload.mes_referencia !== undefined) {
          updateData.semana = semanaNova;
          const { data_inicio, data_fim } = calcularDatasSemana(semanaNova, mesNova);
          updateData.data_inicio = data_inicio;
          updateData.data_fim = data_fim;
        }
        const meta = await prisma.metaNova.update({ where: { id }, data: updateData, include: { equipe: { select: { id: true, nome: true } } } });
        return { ok: true, dados: { meta: await serializarMetaNova(meta) } };
      } catch { return erroInterno("Erro ao atualizar meta."); }
    },
  },
  desativar: {
    async executar(contexto: ContextoOperacao, entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      const parsed = schemaIdMeta.safeParse(entrada);
      if (!parsed.success) return validacao("Meta obrigatória.");
      const meta = await prisma.metaNova.findFirst({ where: { id: parsed.data.id, id_empresa: contexto.id_empresa, ativo: true } });
      if (!meta) return naoEncontrado("Meta não encontrada ou já inativa.");
      if (contexto.perfil === "COLABORADOR" || !escopoGerente(contexto, meta.id_equipe)) return semPermissao();
      try {
        await prisma.metaNova.update({ where: { id: meta.id }, data: { ativo: false } });
        return { ok: true, dados: { ok: true } };
      } catch { return erroInterno("Erro ao arquivar meta."); }
    },
  },
  progresso: {
    async executar(contexto: ContextoOperacao, entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      const parsed = schemaIdMeta.safeParse(entrada);
      if (!parsed.success) return validacao("Meta obrigatória.");
      const meta = await prisma.metaNova.findFirst({ where: { id: parsed.data.id, id_empresa: contexto.id_empresa }, include: { equipe: { select: { id: true, nome: true } } } });
      if (!meta) return naoEncontrado("Meta nao encontrada.");
      if (contexto.perfil === "COLABORADOR" || !escopoGerente(contexto, meta.id_equipe)) return semPermissao();
      return { ok: true, dados: (await serializarMetaNova(meta)).progresso };
    },
  },
  ranking: {
    async executar(contexto: ContextoOperacao, entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      if (contexto.perfil === "COLABORADOR") return semPermissao();
      const parsed = schemaRankingMetas.safeParse(entrada);
      if (!parsed.success) return validacao("Parâmetros de busca inválidos.");
      if (!escopoGerente(contexto, parsed.data.id_equipe)) return semPermissao();
      try {
        const where: Record<string, unknown> = { id_empresa: contexto.id_empresa, ativo: true };
        if (contexto.perfil === "GERENTE") where.id_equipe = contexto.id_pdv;
        else if (parsed.data.id_equipe) where.id_equipe = parsed.data.id_equipe;
        if (parsed.data.mes_referencia) where.mes_referencia = parsed.data.mes_referencia;
        const rows = await prisma.metaNova.findMany({ where, include: { equipe: { select: { id: true, nome: true } } } });
        const metas = await Promise.all(rows.map(serializarMetaNova));
        const baseRanking = calcularRanking(metas as RankingItem[]);
        // mes_referencia por item: sem filtro de mes, o resultado mistura meses;
        // cada item carrega o seu mes para comparacoes historicas sem ambiguidade.
        const mesPorEquipe = new Map<string, string | null>();
        for (const m of metas as Array<{ id_equipe: string | null; mes_referencia: string | null }>) {
          if (m.id_equipe) mesPorEquipe.set(m.id_equipe, m.mes_referencia);
        }
        const rankingCompleto = baseRanking.map((item) => ({
          ...item,
          mes_referencia: mesPorEquipe.get(item.id_equipe) ?? null,
        }));
        const mediaGeral = rankingCompleto.length > 0 ? Number((rankingCompleto.reduce((acc, item) => acc + item.percentual, 0) / rankingCompleto.length).toFixed(1)) : 0;
        const pagina = paginacaoSolicitada(entrada);
        if (!pagina) return { ok: true, dados: { ranking: rankingCompleto, media_geral: mediaGeral, total_participantes: rankingCompleto.length } };
        const inicio = (pagina.pagina - 1) * pagina.limite;
        const ranking = rankingCompleto.slice(inicio, inicio + pagina.limite);
        return { ok: true, dados: { ranking, media_geral: mediaGeral, total_participantes: rankingCompleto.length, ...metadadosPaginacao(pagina, rankingCompleto.length) } };
      } catch { return erroInterno("Erro ao calcular ranking."); }
    },
  },
};
