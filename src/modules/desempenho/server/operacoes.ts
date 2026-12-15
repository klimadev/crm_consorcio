import { z } from "zod/v4";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import { sessaoDoContexto } from "@/lib/contexto-operacao";
import { whereLeadsPorPerfil } from "@/lib/permissoes";
import { campoPeriodoHumanizado, resolverFaixaPeriodo } from "@/lib/mcp/periodo";
import { prisma } from "@/lib/prisma";

const mesRef = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mês inválido. Use YYYY-MM.")
  .describe("Mês em YYYY-MM; ausente usa o período pedido ou todo o histórico.");

const dataIso = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}/, "Data inválida. Use YYYY-MM-DD.")
  .describe("Data inicial/final ISO (YYYY-MM-DD).");

export const schemaHistoricoDesempenho = z
  .object({
    periodo: campoPeriodoHumanizado.optional(),
    data_inicial: dataIso.optional(),
    data_final: dataIso.optional(),
    mes_referencia: mesRef.optional(),
    id_funcionario: z.string().trim().min(1).optional().describe("Restringe a um funcionário (UUID)."),
    id_pdv: z.string().trim().min(1).optional().describe("Restringe a um PDV/equipe (UUID)."),
    agrupar_por: z
      .enum(["mes", "mes_funcionario", "mes_pdv"])
      .default("mes")
      .describe("mes: um item por mês; mes_funcionario: por mês e funcionário; mes_pdv: por mês e PDV."),
    pagina: z.coerce.number().int().min(1).optional().describe("Página (a partir de 1); com pagina, pagina o resultado."),
    limite: z.coerce.number().int().min(1).max(100).optional().describe("Itens por página, até 100."),
  })
  .strict()
  .describe("Desempenho histórico consolidado por mês/funcionário/PDV.");

function chaveMes(data: Date): string | null {
  if (Number.isNaN(data.getTime())) return null;
  return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}`;
}

type Linha = {
  chave: string;
  mes_referencia: string;
  id_funcionario?: string;
  nome_funcionario?: string;
  id_pdv?: string | null;
  nome_pdv?: string | null;
  negocios_criados: number;
  ganhos: number;
  ganhos_valor: number;
  aprovados: number;
  aprovados_valor: number;
  perdidos: number;
  abertos: number;
  valor_criado: number;
  parcelas_pagas_qtd: number;
  parcelas_pagas_valor: number;
};

export const desempenhoOperacoes = {
  historico: {
    async executar(
      contexto: ContextoOperacao,
      entrada: unknown,
    ): Promise<ResultadoOperacao<unknown>> {
      const parsed = schemaHistoricoDesempenho.safeParse(entrada ?? {});
      if (!parsed.success) {
        return { ok: false, codigo: "VALIDACAO", erro: "Parâmetros de desempenho inválidos." };
      }
      const args = parsed.data;
      const sessao = sessaoDoContexto(contexto);
      try {
        const whereLeads = await whereLeadsPorPerfil(sessao);
        // Escopo titular sempre via whereLeadsPorPerfil; filtros extras só estreitam.
        const where: Record<string, unknown> = { ...(whereLeads as Record<string, unknown>) };
        if (args.id_funcionario) where.id_funcionario = args.id_funcionario;
        if (args.id_pdv) where.funcionario = { id_pdv: args.id_pdv };

        let inicio: Date | undefined;
        let fim: Date | undefined;
        const faixaResolvida = resolverFaixaPeriodo({
          periodo: args.periodo,
          mes_referencia: args.mes_referencia,
          data_inicial: args.data_inicial,
          data_final: args.data_final,
        });
        if (faixaResolvida.erro) {
          return { ok: false, codigo: "VALIDACAO", erro: faixaResolvida.erro };
        }
        if (faixaResolvida.faixa) {
          // datas explicitas com um lado so: nao inventa o outro
          if (args.periodo || args.mes_referencia || args.data_inicial) inicio = faixaResolvida.faixa.inicio;
          if (args.periodo || args.mes_referencia || args.data_final) fim = faixaResolvida.faixa.fim;
        }

        const leads = await prisma.lead.findMany({
          where: where as never,
          select: {
            id: true,
            valor_consorcio: true,
            criado_em: true,
            aprovado_em: true,
            id_funcionario: true,
            funcionario: { select: { nome: true, id_pdv: true, pdv: { select: { nome: true } } } },
            estagio: { select: { tipo: true } },
          },
        });

        const noPeriodo = (d: Date | null | undefined) =>
          d != null && (!inicio || d >= inicio) && (!fim || d <= fim);

        const linhas = new Map<string, Linha>();
        const linhaDe = (lead: (typeof leads)[number], mes: string): Linha => {
          const porFunc = args.agrupar_por === "mes_funcionario";
          const porPdv = args.agrupar_por === "mes_pdv";
          const chave = porFunc
            ? `${mes}|${lead.id_funcionario}`
            : porPdv
              ? `${mes}|${lead.funcionario.id_pdv ?? ""}`
              : mes;
          let linha = linhas.get(chave);
          if (!linha) {
            linha = {
              chave,
              mes_referencia: mes,
              ...(porFunc
                ? { id_funcionario: lead.id_funcionario, nome_funcionario: lead.funcionario.nome }
                : {}),
              ...(porPdv
                ? { id_pdv: lead.funcionario.id_pdv, nome_pdv: lead.funcionario.pdv?.nome ?? null }
                : {}),
              negocios_criados: 0,
              ganhos: 0,
              ganhos_valor: 0,
              aprovados: 0,
              aprovados_valor: 0,
              perdidos: 0,
              abertos: 0,
              valor_criado: 0,
              parcelas_pagas_qtd: 0,
              parcelas_pagas_valor: 0,
            };
            linhas.set(chave, linha);
          }
          return linha;
        };

        const idsLeadsNoEscopo = new Set<string>();
        for (const lead of leads) {
          // Criados no período (ou todos, se sem período)
          if (noPeriodo(lead.criado_em)) {
            idsLeadsNoEscopo.add(lead.id);
            const mesCriacao = chaveMes(lead.criado_em);
            if (!mesCriacao) continue;
            const linha = linhaDe(lead, mesCriacao);
            linha.negocios_criados += 1;
            linha.valor_criado += lead.valor_consorcio;
            if (lead.estagio.tipo === "GANHO") {
              linha.ganhos += 1;
              linha.ganhos_valor += lead.valor_consorcio;
            } else if (lead.estagio.tipo === "PERDIDO") {
              linha.perdidos += 1;
            } else {
              linha.abertos += 1;
            }
          }
          // Aprovados no período: mês da aprovação independe do mês de criação
          if (lead.aprovado_em && noPeriodo(lead.aprovado_em)) {
            const mesAprovacao = chaveMes(lead.aprovado_em);
            if (!mesAprovacao) continue;
            idsLeadsNoEscopo.add(lead.id);
            const linha = linhaDe(lead, mesAprovacao);
            linha.aprovados += 1;
            linha.aprovados_valor += lead.valor_consorcio;
          }
        }

        // Parcelas pagas no período, atribuídas ao lead (e funcionário/PDV do lead)
        if (idsLeadsNoEscopo.size > 0) {
          const pagas = await prisma.parcela.findMany({
            where: {
              id_empresa: sessao.id_empresa,
              status: "PAGA",
              id_lead: { in: [...idsLeadsNoEscopo] },
              ...(inicio || fim
                ? {
                    data_pagamento: {
                      ...(inicio ? { gte: inicio } : {}),
                      ...(fim ? { lte: fim } : {}),
                    },
                  }
                : {}),
            },
            select: { id_lead: true, valor: true, data_pagamento: true },
          });
          const leadPorId = new Map(leads.map((l) => [l.id, l]));
          for (const parcela of pagas) {
            const lead = leadPorId.get(parcela.id_lead);
            if (!lead || !parcela.data_pagamento) continue;
            const mesPagamento = chaveMes(parcela.data_pagamento);
            if (!mesPagamento) continue;
            const linha = linhaDe(lead, mesPagamento);
            linha.parcelas_pagas_qtd += 1;
            linha.parcelas_pagas_valor += parcela.valor;
          }
        }

        const todas = [...linhas.values()].sort((a, b) =>
          a.mes_referencia.localeCompare(b.mes_referencia) ||
          (a.nome_funcionario ?? "").localeCompare(b.nome_funcionario ?? "") ||
          (a.nome_pdv ?? "").localeCompare(b.nome_pdv ?? ""),
        );
        for (const linha of todas) {
          linha.ganhos_valor = Number(linha.ganhos_valor.toFixed(2));
          linha.aprovados_valor = Number(linha.aprovados_valor.toFixed(2));
          linha.valor_criado = Number(linha.valor_criado.toFixed(2));
          linha.parcelas_pagas_valor = Number(linha.parcelas_pagas_valor.toFixed(2));
        }

        const rankingFuncionario = args.agrupar_por === "mes_funcionario"
          ? [...todas]
              .sort((a, b) => b.aprovados_valor - a.aprovados_valor || b.aprovados - a.aprovados)
              .map((linha, indice) => ({
                posicao: indice + 1,
                mes_referencia: linha.mes_referencia,
                id_funcionario: linha.id_funcionario,
                nome_funcionario: linha.nome_funcionario,
                aprovados: linha.aprovados,
                aprovados_valor: linha.aprovados_valor,
                ganhos_valor: linha.ganhos_valor,
                parcelas_pagas_valor: linha.parcelas_pagas_valor,
              }))
          : undefined;

        // Mes corrente e parcial por definicao: sinaliza p/ nao comparar cru com meses fechados.
        const mesAtual = chaveMes(new Date());
        const mesesVazios = todas.filter((l) => l.negocios_criados === 0 && l.aprovados === 0 && l.parcelas_pagas_qtd === 0);
        const mesCorrenteIncompleto = mesAtual
          ? todas.some((l) => l.mes_referencia === mesAtual)
          : false;
        const paginaSolicitada = args.pagina !== undefined || args.limite !== undefined;
        const limite = Math.min(Math.max(args.limite ?? 20, 1), 100);
        const pagina = Math.max(args.pagina ?? 1, 1);
        const inicioPagina = (pagina - 1) * limite;
        const itens = paginaSolicitada ? todas.slice(inicioPagina, inicioPagina + limite) : todas;

        return {
          ok: true,
          dados: {
            periodo: todas.length
              ? {
                  mes_inicial: todas[0]?.mes_referencia ?? null,
                  mes_final: todas[todas.length - 1]?.mes_referencia ?? null,
                }
              : { mes_inicial: null, mes_final: null },
            agrupar_por: args.agrupar_por,
            mes_corrente: mesAtual,
            mes_corrente_incompleto: mesCorrenteIncompleto,
            meses_sem_movimento: mesesVazios.map((l) => l.mes_referencia),
            resultados: itens,
            total: todas.length,
            ...(rankingFuncionario ? { ranking_funcionarios: rankingFuncionario.slice(0, 100) } : {}),
            ...(paginaSolicitada
              ? {
                  pagina,
                  limite,
                  total_paginas: Math.max(1, Math.ceil(todas.length / limite)),
                  tem_mais: inicioPagina + itens.length < todas.length,
                }
              : {}),
          },
        };
      } catch {
        return { ok: false, codigo: "ERRO_INTERNO", erro: "Erro ao consultar desempenho histórico." };
      }
    },
  },
};
