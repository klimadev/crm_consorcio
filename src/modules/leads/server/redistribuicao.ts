import { prisma } from "@/lib/prisma";
import type { CasoDeUso } from "@/lib/dominio";
import { esquemaRedistribuirLeadsEmAtendimento } from "@/lib/validacoes";
import {
  escolherMenosCarregado,
  obterCargaAtualColaboradores,
  proximoColaboradorRoundRobin,
} from "@/lib/distribuicao-leads";
import type { ColaboradorInfo, CargaLeadPorColaborador } from "@/lib/distribuicao-leads";
import { comErroInterno, falha, sucesso, validarEntrada } from "./compartilhado";

const resultadoVazio = {
  avaliados: 0,
  elegiveis: 0,
  reatribuidos: 0,
  ignoradosSemDestino: 0,
  detalhes: [],
};

export const redistribuirLeads: CasoDeUso<unknown, unknown> = {
  executar: (contexto, entrada) => comErroInterno("Erro ao redistribuir leads.", async () => {
    if (contexto.perfil === "COLABORADOR") return falha("SEM_PERMISSAO", "Sem permissão.");
    const validacao = validarEntrada(esquemaRedistribuirLeadsEmAtendimento, entrada ?? {});
    if (!validacao.ok) return validacao;
    const { modo, limite, id_pdv } = validacao.dados;
    const filtroPdvSessao = contexto.perfil === "GERENTE" ? contexto.id_pdv : null;
    const idPdvEfetivo = filtroPdvSessao ?? id_pdv ?? null;

    const colaboradoresAtivos = await prisma.funcionario.findMany({
      where: {
        id_empresa: contexto.id_empresa,
        ativo: true,
        cargo: "COLABORADOR",
        ...(idPdvEfetivo ? { id_pdv: idPdvEfetivo } : {}),
      },
      select: { id: true, id_pdv: true, nome: true },
    });
    if (!colaboradoresAtivos.length) return sucesso({ ...resultadoVazio, detalhes: [] });

    const colaboradoresPorPdv = new Map<string, ColaboradorInfo[]>();
    for (const colaborador of colaboradoresAtivos) {
      const lista = colaboradoresPorPdv.get(colaborador.id_pdv) ?? [];
      lista.push({ id: colaborador.id, nome: colaborador.nome });
      colaboradoresPorPdv.set(colaborador.id_pdv, lista);
    }

    let whereLead: Record<string, unknown> = {
      id_empresa: contexto.id_empresa,
      funcionario: { ativo: true, ...(idPdvEfetivo ? { id_pdv: idPdvEfetivo } : {}) },
    };
    if (modo === "indefinidos") {
      const estagioIndefinido = await prisma.estagioFunil.findFirst({
        where: { id_empresa: contexto.id_empresa, nome: "Indefinido" },
        select: { id: true },
      });
      if (!estagioIndefinido) return sucesso({ ...resultadoVazio, detalhes: [] });
      whereLead = { ...whereLead, id_estagio: estagioIndefinido.id };
    } else {
      whereLead = {
        ...whereLead,
        atualizado_em: { lte: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000) },
        estagio: { tipo: { notIn: ["GANHO", "PERDIDO"] } },
      };
    }

    const leads = await prisma.lead.findMany({
      where: whereLead,
      include: { funcionario: { select: { id: true, id_pdv: true } } },
      orderBy: { atualizado_em: "asc" },
      ...(limite !== undefined ? { take: limite } : {}),
    });
    const detalhes: Array<{ leadId: string; deFuncionarioId: string; paraFuncionarioId: string }> = [];
    let reatribuidos = 0;
    let ignoradosSemDestino = 0;
    const cargaPorPdvCache = new Map<string, CargaLeadPorColaborador>();
    const indicePorPdv = new Map<string, number>();

    for (const lead of leads) {
      const idPdvLead = lead.funcionario.id_pdv;
      const pool = colaboradoresPorPdv.get(idPdvLead) ?? [];
      if (!pool.length) {
        ignoradosSemDestino += 1;
        continue;
      }
      let novoFuncionarioId: string;
      if (modo === "indefinidos") {
        const indice = indicePorPdv.get(idPdvLead) ?? 0;
        const { colaborador, proximoIndice } = proximoColaboradorRoundRobin(pool, indice);
        indicePorPdv.set(idPdvLead, proximoIndice);
        novoFuncionarioId = colaborador.id;
      } else {
        let carga = cargaPorPdvCache.get(idPdvLead);
        if (!carga) {
          carga = await obterCargaAtualColaboradores(contexto.id_empresa, pool.map((item) => item.id));
          cargaPorPdvCache.set(idPdvLead, carga);
        }
        const melhor = escolherMenosCarregado(pool, carga);
        if (!melhor) {
          ignoradosSemDestino += 1;
          continue;
        }
        novoFuncionarioId = melhor.id;
        if (novoFuncionarioId === lead.id_funcionario) {
          ignoradosSemDestino += 1;
          continue;
        }
      }

      const atualizado = await prisma.lead.updateMany({
        where: { id: lead.id, id_empresa: contexto.id_empresa },
        data: { id_funcionario: novoFuncionarioId },
      });
      if (atualizado.count > 0) {
        reatribuidos += 1;
        detalhes.push({
          leadId: lead.id,
          deFuncionarioId: lead.id_funcionario,
          paraFuncionarioId: novoFuncionarioId,
        });
        if (modo !== "indefinidos") {
          const carga = cargaPorPdvCache.get(idPdvLead)!;
          carga.set(novoFuncionarioId, (carga.get(novoFuncionarioId) ?? 0) + 1);
          carga.set(lead.id_funcionario, Math.max(0, (carga.get(lead.id_funcionario) ?? 1) - 1));
        }
      }
    }

    return sucesso({
      avaliados: leads.length,
      elegiveis: leads.length,
      reatribuidos,
      ignoradosSemDestino,
      detalhes,
    });
  }),
};
