import { z } from "zod";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import { sessaoDoContexto } from "@/lib/contexto-operacao";
import { prisma } from "@/lib/prisma";
import { whereLeadsPorPerfil } from "@/lib/permissoes";
import { detectarPendenciasDinamicas } from "@/lib/pendencias-dinamicas";
import { resolverPeriodoHumanizado } from "@/lib/mcp/periodo";
import type {
  ResumoPeriodoFiltro, ResumoResposta, ResumoSerieMensal, ResumoSerieSemanal,
  ResumoRankingAtendente, ResumoParticipacaoAtendente, ResumoPendenciaItem,
} from "@/lib/api/resumo";

export const schemaResumoDashboard = z.object({
  periodo: z.union([z.enum(["mensal", "semanal", "todo"]), z.string().min(2).max(80)]).optional().describe("Período dos indicadores: mensal/semanal/todo ou expressao humanizada resolvida no servidor (ex.: ultimos 32 dias, este mes)."),
  data_inicial: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}/).optional().describe("Início do período livre (YYYY-MM-DD); exige data_final."),
  data_final: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}/).optional().describe("Fim do período livre (YYYY-MM-DD); exige data_inicial."),
}).strict();

function somarPercentual(atual: number, anterior: number) {
  if (anterior > 0) return Number((((atual - anterior) / anterior) * 100).toFixed(1));
  return atual > 0 ? 100 : 0;
}
function normalizarMes(data: Date) { return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}`; }
function inicioDoDia(data: Date) { return new Date(data.getFullYear(), data.getMonth(), data.getDate(), 0, 0, 0, 0); }
function fimDoDia(data: Date) { return new Date(data.getFullYear(), data.getMonth(), data.getDate(), 23, 59, 59, 999); }
function diferencaDias(inicio: Date, fim: Date) { return Math.floor((fim.getTime() - inicio.getTime()) / 86400000) + 1; }
function obterFaixaPorPeriodo(periodo: ResumoPeriodoFiltro, hoje: Date) {
  const hojeInicio = inicioDoDia(hoje);
  const hojeFim = fimDoDia(hoje);
  if (periodo === "semanal") {
    const diaSemana = hojeInicio.getDay() || 7;
    const inicio = new Date(hojeInicio);
    inicio.setDate(hojeInicio.getDate() - diaSemana + 1);
    return { inicio, fim: hojeFim };
  }
  if (periodo === "mensal") return { inicio: new Date(hojeInicio.getFullYear(), hojeInicio.getMonth(), 1), fim: hojeFim };
  return { inicio: new Date(hojeInicio.getFullYear() - 1, hojeInicio.getMonth(), 1), fim: hojeFim };
}
function porcentagemSobreposicao(a: { inicio: Date; fim: Date }, b: { inicio: Date; fim: Date }) {
  const inicio = Math.max(a.inicio.getTime(), b.inicio.getTime());
  const fim = Math.min(a.fim.getTime(), b.fim.getTime());
  if (inicio > fim) return 0;
  const diasMeta = diferencaDias(b.inicio, b.fim);
  if (diasMeta <= 0) return 0;
  return Math.min(1, Math.max(0, (Math.floor((fim - inicio) / 86400000) + 1) / diasMeta));
}

export const resumoOperacoes = {
  resumo: {
    async executar(contexto: ContextoOperacao, entrada: unknown): Promise<ResultadoOperacao<ResumoResposta>> {
      const parsed = schemaResumoDashboard.safeParse(entrada);
      if (!parsed.success) return { ok: false, erro: "Período inválido.", codigo: "VALIDACAO" };
      const sessao = sessaoDoContexto(contexto);
      const whereLeads = await whereLeadsPorPerfil(sessao);
      const hoje = new Date();
      const periodoBruto = parsed.data.periodo ?? "mensal";
      const periodoEnum: ResumoPeriodoFiltro =
        periodoBruto === "mensal" || periodoBruto === "semanal" || periodoBruto === "todo" ? periodoBruto : "mensal";
      let faixaSelecionada = obterFaixaPorPeriodo(periodoEnum, hoje);
      let tipoFaixa = periodoBruto as string;
      const faixaHumanizada =
        typeof periodoBruto === "string" && !["mensal", "semanal", "todo"].includes(periodoBruto)
          ? resolverPeriodoHumanizado(periodoBruto, hoje)
          : null;
      if (typeof periodoBruto === "string" && !["mensal", "semanal", "todo"].includes(periodoBruto) && !faixaHumanizada) {
        return { ok: false, erro: "Período inválido. Use mensal/semanal/todo ou ex.: ultimos 32 dias.", codigo: "VALIDACAO" };
      }
      if (faixaHumanizada) {
        faixaSelecionada = { inicio: faixaHumanizada.inicio, fim: faixaHumanizada.fim };
        tipoFaixa = "personalizado";
      }
      if (!faixaHumanizada && parsed.data.data_inicial && parsed.data.data_final) {
        const inicioLivre = new Date(`${parsed.data.data_inicial.slice(0, 10)}T00:00:00`);
        const fimLivre = new Date(`${parsed.data.data_final.slice(0, 10)}T23:59:59.999`);
        if (Number.isNaN(inicioLivre.getTime()) || Number.isNaN(fimLivre.getTime()) || fimLivre < inicioLivre) {
          return { ok: false, erro: "Período livre inválido.", codigo: "VALIDACAO" };
        }
        faixaSelecionada = { inicio: inicioLivre, fim: fimLivre };
        tipoFaixa = "personalizado";
      }
      const totalDiasFaixa = diferencaDias(faixaSelecionada.inicio, faixaSelecionada.fim);
      const inicioPeriodoAnterior = new Date(faixaSelecionada.inicio);
      inicioPeriodoAnterior.setDate(inicioPeriodoAnterior.getDate() - totalDiasFaixa);
      const fimPeriodoAnterior = new Date(faixaSelecionada.inicio.getTime() - 1);
      const leads = await prisma.lead.findMany({ where: whereLeads, include: { estagio: true, funcionario: { select: { id: true, nome: true, email: true, id_pdv: true } } } });
      const leadsPeriodoAtual = leads.filter((lead) => lead.criado_em >= faixaSelecionada.inicio && lead.criado_em <= faixaSelecionada.fim);
      const ganhos = leadsPeriodoAtual.filter((lead) => lead.estagio.tipo === "GANHO");
      const perdidos = leadsPeriodoAtual.filter((lead) => lead.estagio.tipo === "PERDIDO");
      const abertos = leadsPeriodoAtual.filter((lead) => lead.estagio.tipo === "ABERTO");
      const negociosPeriodoAnterior = leads.filter((lead) => lead.criado_em >= inicioPeriodoAnterior && lead.criado_em <= fimPeriodoAnterior);
      const variacoes = {
        negocios: somarPercentual(leadsPeriodoAtual.length, negociosPeriodoAnterior.length),
        ganhos: somarPercentual(ganhos.length, negociosPeriodoAnterior.filter((lead) => lead.estagio.tipo === "GANHO").length),
        perdidos: somarPercentual(perdidos.length, negociosPeriodoAnterior.filter((lead) => lead.estagio.tipo === "PERDIDO").length),
        aberto: somarPercentual(abertos.length, negociosPeriodoAnterior.filter((lead) => lead.estagio.tipo === "ABERTO").length),
      };
      const totalMesesNoPeriodo = Math.max(1, ((faixaSelecionada.fim.getFullYear() - faixaSelecionada.inicio.getFullYear()) * 12) + (faixaSelecionada.fim.getMonth() - faixaSelecionada.inicio.getMonth()) + 1);
      const meses = Array.from({ length: totalMesesNoPeriodo }).map((_, indice) => {
        const data = new Date(faixaSelecionada.inicio.getFullYear(), faixaSelecionada.inicio.getMonth() + indice, 1);
        return { chave: normalizarMes(data), label: data.toLocaleDateString("pt-BR", { month: "short", year: "2-digit" }), ganhos: 0, perdidos: 0, abertos: 0 };
      });
      for (const lead of leadsPeriodoAtual) {
        const alvo = meses.find((mes) => mes.chave === normalizarMes(lead.criado_em));
        if (!alvo) continue;
        if (lead.estagio.tipo === "GANHO") alvo.ganhos += 1;
        else if (lead.estagio.tipo === "PERDIDO") alvo.perdidos += 1;
        else alvo.abertos += 1;
      }
      const evolucaoSemanalMap = new Map<string, { label: string; ordem: number; inicio: Date; fim: Date; cotas: number; volume: number }>();
      if (periodoEnum === "semanal" || (periodoEnum === "mensal" && totalDiasFaixa <= 10)) {
        for (let indice = 0; indice < totalDiasFaixa; indice += 1) {
          const data = new Date(faixaSelecionada.inicio);
          data.setDate(faixaSelecionada.inicio.getDate() + indice);
          evolucaoSemanalMap.set(`dia-${indice}`, {
            label: periodoEnum === "semanal" ? data.toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit" }) : data.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }),
            ordem: indice, inicio: inicioDoDia(data), fim: fimDoDia(data), cotas: 0, volume: 0,
          });
        }
      } else if (periodoEnum === "mensal" && !faixaHumanizada) {
        const totalSemanas = Math.max(1, Math.floor((faixaSelecionada.fim.getDate() - 1) / 7) + 1);
        for (let semana = 1; semana <= totalSemanas; semana += 1) {
          const inicio = new Date(faixaSelecionada.inicio.getFullYear(), faixaSelecionada.inicio.getMonth(), (semana - 1) * 7 + 1);
          const fim = new Date(inicio); fim.setDate(inicio.getDate() + 6); fim.setHours(23, 59, 59, 999);
          if (fim > faixaSelecionada.fim) fim.setTime(faixaSelecionada.fim.getTime());
          evolucaoSemanalMap.set(`semana-${semana}`, { label: `Semana ${semana}`, ordem: semana, inicio, fim, cotas: 0, volume: 0 });
        }
      } else {
        for (let indice = 0; indice < 12; indice += 1) {
          const data = new Date(faixaSelecionada.inicio.getFullYear(), faixaSelecionada.inicio.getMonth() + indice, 1);
          const fimMes = new Date(data.getFullYear(), data.getMonth() + 1, 0, 23, 59, 59, 999);
          evolucaoSemanalMap.set(`mes-${indice}`, { label: data.toLocaleDateString("pt-BR", { month: "short", year: "2-digit" }), ordem: indice, inicio: data, fim: fimMes > faixaSelecionada.fim ? faixaSelecionada.fim : fimMes, cotas: 0, volume: 0 });
        }
      }
      for (const lead of leads) {
        if (lead.estagio.tipo !== "GANHO" || !lead.aprovado_em) continue;
        const dataAprovacao = new Date(lead.aprovado_em);
        if (dataAprovacao < faixaSelecionada.inicio || dataAprovacao > faixaSelecionada.fim) continue;
        for (const bucket of evolucaoSemanalMap.values()) {
          if (dataAprovacao >= bucket.inicio && dataAprovacao <= bucket.fim) { bucket.cotas += 1; bucket.volume += lead.valor_consorcio; break; }
        }
      }
      const metasGanhos = await prisma.metaNova.findMany({
        where: { id_empresa: sessao.id_empresa, ativo: true, origem: "FECHADOS", data_inicio: { lte: faixaSelecionada.fim }, data_fim: { gte: faixaSelecionada.inicio }, ...(sessao.perfil === "GERENTE" && sessao.id_pdv ? { id_equipe: sessao.id_pdv } : {}) },
        select: { id: true, tipo_meta: true, alvo: true, data_inicio: true, data_fim: true },
      });
      const evolucaoSemanal: ResumoSerieSemanal[] = Array.from(evolucaoSemanalMap.values()).sort((a, b) => a.ordem - b.ordem).map((bucket) => {
        let metaCotas = 0; let metaVolume = 0;
        for (const meta of metasGanhos) {
          const peso = porcentagemSobreposicao({ inicio: bucket.inicio, fim: bucket.fim }, { inicio: meta.data_inicio, fim: meta.data_fim });
          if (peso <= 0) continue;
          if (meta.tipo_meta === "VOLUME") metaCotas += meta.alvo * peso; else metaVolume += meta.alvo * peso;
        }
        const metaCotasNormalizada = Math.round(metaCotas); const metaVolumeNormalizada = Number(metaVolume.toFixed(2));
        return { label: bucket.label, cotas: bucket.cotas, volume: Number(bucket.volume.toFixed(2)), metaCotas: metaCotasNormalizada, metaVolume: metaVolumeNormalizada, bateuMetaCotas: metaCotasNormalizada > 0 ? bucket.cotas >= metaCotasNormalizada : false, bateuMetaVolume: metaVolumeNormalizada > 0 ? bucket.volume >= metaVolumeNormalizada : false };
      });
      const porFuncionario = new Map<string, { nome: string; email: string; quantidade: number; valor: number }>();
      for (const lead of leadsPeriodoAtual) {
        const funcionario = lead.funcionario;
        const existente = porFuncionario.get(funcionario.id) ?? { nome: funcionario.nome, email: funcionario.email, quantidade: 0, valor: 0 };
        existente.quantidade += 1; existente.valor += lead.valor_consorcio; porFuncionario.set(funcionario.id, existente);
      }
      const participacaoAtendentes: ResumoParticipacaoAtendente[] = Array.from(porFuncionario.entries()).sort((a, b) => b[1].quantidade - a[1].quantidade).map(([funcionarioId, item]) => ({ funcionarioId, nome: item.nome, email: item.email, quantidade: item.quantidade, valor: item.valor, percentual: leadsPeriodoAtual.length > 0 ? Number(((item.quantidade / leadsPeriodoAtual.length) * 100).toFixed(1)) : 0 }));
      const rankingsAtendentes: ResumoRankingAtendente[] = Array.from(porFuncionario.entries()).sort((a, b) => b[1].quantidade - a[1].quantidade).map(([funcionarioId, item]) => ({ funcionarioId, nome: item.nome, email: item.email, quantidadeNegocios: item.quantidade, ticketMedio: item.quantidade > 0 ? Number((item.valor / item.quantidade).toFixed(2)) : 0, valorTotal: Number(item.valor.toFixed(2)) }));
      for (const ranking of rankingsAtendentes) {
        const quantidadeComValor = leadsPeriodoAtual.filter((lead) => lead.funcionario.id === ranking.funcionarioId && lead.valor_consorcio > 0).length;
        ranking.ticketMedio = quantidadeComValor > 0 ? Number((ranking.valorTotal / quantidadeComValor).toFixed(2)) : 0;
      }
      const pendencias = await detectarPendenciasDinamicas(sessao.id_empresa, sessao.perfil === "COLABORADOR" ? sessao.id_usuario : undefined, whereLeads);
      const pendenciasPorTipo = new Map<string, number>();
      for (const pendencia of pendencias) pendenciasPorTipo.set(pendencia.tipo, (pendenciasPorTipo.get(pendencia.tipo) ?? 0) + 1);
      const itensPendencia: ResumoPendenciaItem[] = Array.from(pendenciasPorTipo.entries()).sort((a, b) => b[1] - a[1]).map(([tipo, quantidade]) => ({ tipo, quantidade, descricao: tipo.replaceAll("_", " ").toLowerCase() }));
      return { ok: true, dados: {
        resumo: { totalNegocios: leadsPeriodoAtual.length, totalGanhosValor: ganhos.reduce((acc, lead) => acc + lead.valor_consorcio, 0), totalGanhosQuantidade: ganhos.length, totalPerdidosValor: perdidos.reduce((acc, lead) => acc + lead.valor_consorcio, 0), totalPerdidosQuantidade: perdidos.length, totalEmAbertoValor: abertos.reduce((acc, lead) => acc + lead.valor_consorcio, 0), totalEmAbertoQuantidade: abertos.length },
        variacoes,
        graficos: { evolucaoMensal: meses.map(({ label, ganhos: g, perdidos: p, abertos: a }): ResumoSerieMensal => ({ label, ganhos: g, perdidos: p, abertos: a })), evolucaoSemanal, participacaoAtendentes },
        rankings: { atendentes: rankingsAtendentes },
        operacao: { pendencias: { total: pendencias.length, criticas: pendencias.filter((p) => p.tipo === "DOCUMENTO_APROVACAO_PENDENTE" || p.tipo === "PLANO_PAGAMENTO_PENDENTE").length, alertas: pendencias.filter((p) => p.tipo === "ESTAGIO_PARADO" || p.tipo === "APROVACAO_GERENCIA_PENDENTE").length, leadsImpactados: new Set(pendencias.map((p) => p.id_lead)).size, itens: itensPendencia } },
        meta: { perfil: sessao.perfil, visaoEquipe: sessao.perfil !== "COLABORADOR", visaoIndividual: sessao.perfil === "COLABORADOR" },
        filtro: { periodo: { tipo: tipoFaixa as ResumoPeriodoFiltro, inicio: faixaSelecionada.inicio.toISOString(), fim: faixaSelecionada.fim.toISOString() } },
      } };
    },
  },
};
