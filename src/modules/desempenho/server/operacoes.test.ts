import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoOperacao } from "@/lib/dominio";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    lead: { findMany: vi.fn<any>() },
    parcela: { findMany: vi.fn<any>() },
  },
}));
vi.mock("@/lib/permissoes", () => ({
  whereLeadsPorPerfil: vi.fn<any>(),
}));

import { prisma } from "@/lib/prisma";
import { whereLeadsPorPerfil } from "@/lib/permissoes";
import { desempenhoOperacoes } from "./operacoes";

const contexto: ContextoOperacao = {
  id_usuario: "user-1",
  id_titular: "emp-1",
  tipo_titular: "CONTA_EMPRESA",
  id_empresa: "emp-1",
  perfil: "EMPRESA",
  id_pdv: null,
  id_chave_api: null,
  id_agente: null,
  origem: "MCP",
  correlation_id: "corr-1",
  permitir_outbound_whatsapp: false,
};

const lead = (over: Record<string, unknown>) => ({
  id: "lead-1",
  valor_consorcio: 10000,
  criado_em: new Date("2026-01-10T12:00:00"),
  aprovado_em: null,
  id_funcionario: "fun-1",
  funcionario: { nome: "Ana", id_pdv: "pdv-1", pdv: { nome: "PDV A" } },
  estagio: { tipo: "ABERTO" },
  ...over,
});

describe("crm_performance_history", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(whereLeadsPorPerfil).mockResolvedValue({ id_empresa: "emp-1" } as never);
    vi.mocked(prisma.parcela.findMany).mockResolvedValue([] as never);
  });

  it("consolida por mês e encontra o melhor mês por aprovados_valor", async () => {
    vi.mocked(prisma.lead.findMany).mockResolvedValue([
      lead({ id: "l1", criado_em: new Date("2026-01-05T12:00:00"), aprovado_em: new Date("2026-01-20T12:00:00"), valor_consorcio: 10000, estagio: { tipo: "GANHO" } }),
      lead({ id: "l2", criado_em: new Date("2026-02-02T12:00:00"), aprovado_em: new Date("2026-02-15T12:00:00"), valor_consorcio: 30000, estagio: { tipo: "GANHO" } }),
      lead({ id: "l3", criado_em: new Date("2026-02-10T12:00:00"), aprovado_em: null, valor_consorcio: 5000, estagio: { tipo: "ABERTO" } }),
    ] as never);

    const resultado = await desempenhoOperacoes.historico.executar(contexto, {});
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) throw new Error("falhou");
    const dados = resultado.dados as {
      resultados: Array<{ mes_referencia: string; negocios_criados: number; aprovados: number; aprovados_valor: number; ganhos: number }>;
      periodo: { mes_inicial: string; mes_final: string };
    };
    expect(dados.periodo).toEqual({ mes_inicial: "2026-01", mes_final: "2026-02" });
    expect(dados.resultados).toHaveLength(2);
    expect(dados.resultados[1]).toMatchObject({ mes_referencia: "2026-02", negocios_criados: 2, aprovados: 1, aprovados_valor: 30000, ganhos: 1 });
    const melhor = [...dados.resultados].sort((a, b) => b.aprovados_valor - a.aprovados_valor)[0];
    expect(melhor?.mes_referencia).toBe("2026-02");
  });

  it("agrupa por funcionário com ranking e soma parcelas pagas no mês do pagamento", async () => {
    vi.mocked(prisma.lead.findMany).mockResolvedValue([
      lead({ id: "l1", criado_em: new Date("2026-03-01T12:00:00"), aprovado_em: new Date("2026-03-05T12:00:00"), valor_consorcio: 8000, estagio: { tipo: "GANHO" } }),
      lead({
        id: "l2", criado_em: new Date("2026-03-02T12:00:00"), aprovado_em: new Date("2026-03-06T12:00:00"), valor_consorcio: 20000,
        id_funcionario: "fun-2", funcionario: { nome: "Bruno", id_pdv: "pdv-1", pdv: { nome: "PDV A" } }, estagio: { tipo: "GANHO" },
      }),
    ] as never);
    vi.mocked(prisma.parcela.findMany).mockResolvedValue([
      { id_lead: "l1", valor: 1000, data_pagamento: new Date("2026-04-10T12:00:00") },
    ] as never);

    const resultado = await desempenhoOperacoes.historico.executar(contexto, { agrupar_por: "mes_funcionario" });
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) throw new Error("falhou");
    const dados = resultado.dados as {
      resultados: Array<Record<string, unknown>>;
      ranking_funcionarios: Array<Record<string, unknown>>;
    };
    expect(dados.ranking_funcionarios[0]).toMatchObject({ posicao: 1, nome_funcionario: "Bruno", aprovados_valor: 20000 });
    const linhaAnaAbril = dados.resultados.find((r) => r.nome_funcionario === "Ana" && r.mes_referencia === "2026-04");
    expect(linhaAnaAbril).toMatchObject({ parcelas_pagas_qtd: 1, parcelas_pagas_valor: 1000 });
    // linha de abril nasce do pagamento, nao da criacao
    expect(dados.resultados.some((r) => r.mes_referencia === "2026-04")).toBe(true);
  });

  it("respeita escopo do titular e mes_referencia filtra por aprovacao/criacao", async () => {
    vi.mocked(prisma.lead.findMany).mockResolvedValue([
      lead({ id: "l1", criado_em: new Date("2026-01-05T12:00:00"), aprovado_em: new Date("2026-02-01T12:00:00"), valor_consorcio: 7000, estagio: { tipo: "GANHO" } }),
    ] as never);

    const resultado = await desempenhoOperacoes.historico.executar(contexto, { mes_referencia: "2026-02" });
    expect(whereLeadsPorPerfil).toHaveBeenCalled();
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) throw new Error("falhou");
    const dados = resultado.dados as { resultados: Array<Record<string, unknown>> };
    expect(dados.resultados).toHaveLength(1);
    expect(dados.resultados[0]).toMatchObject({ mes_referencia: "2026-02", aprovados: 1, aprovados_valor: 7000, negocios_criados: 0 });
  });

  it("rejeita mes invalido", async () => {
    const resultado = await desempenhoOperacoes.historico.executar(contexto, { mes_referencia: "2026-13" });
    expect(resultado).toMatchObject({ ok: false, codigo: "VALIDACAO" });
    expect(prisma.lead.findMany).not.toHaveBeenCalled();
  });
});
