import { describe, expect, it, vi, beforeEach } from "vitest";

import type { ContextoOperacao } from "@/lib/dominio";
import { prisma } from "@/lib/prisma";
import {
  consultarResumoAgregado,
  consultarBucketsMensais,
  consultarCarteiraPorLead,
  consultarRecebidosPorFuncionario,
  consultarTotalRecebidoAnterior,
} from "@/lib/financeiro/consultas-recebimentos";
import { montarCarteira } from "@/lib/financeiro/carteira";
import { lerCacheRecebimentos } from "@/lib/financeiro/cache-recebimentos";
import { inicioDoDia } from "@/lib/financeiro/parcelas";
import { consultarCarteiraRecebimentos, obterRecebimentos, resumirRecebimentos } from "@/modules/financeiro/server/recebimentos";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    parcela: {
      groupBy: vi.fn<[unknown], Promise<unknown>>(),
    },
    funcionario: { findMany: vi.fn<[unknown], Promise<unknown>>() },
    lead: { findMany: vi.fn<[unknown], Promise<unknown>>() },
  },
}));

vi.mock("@/lib/financeiro/consultas-recebimentos", () => ({
  consultarResumoAgregado: vi.fn<[unknown, unknown, unknown], Promise<unknown>>(),
  consultarBucketsMensais: vi.fn<[unknown, unknown], Promise<unknown>>(),
  consultarCarteiraPorLead: vi.fn<[unknown, unknown, unknown], Promise<unknown>>(),
  consultarRecebidosPorFuncionario: vi.fn<[unknown, unknown], Promise<unknown>>(),
  consultarTotalRecebidoAnterior: vi.fn<[unknown, unknown, unknown], Promise<unknown>>(),
}));

vi.mock("@/lib/financeiro/carteira", () => ({
  montarCarteira: vi.fn<[unknown], unknown[]>(),
}));

vi.mock("@/lib/financeiro/cache-recebimentos", () => ({
  lerCacheRecebimentos: vi.fn<[unknown], unknown>(),
  gravarCacheRecebimentos: vi.fn<[unknown, unknown], void>(),
}));

vi.mock("@/lib/financeiro/parcelas", () => ({
  inicioDoDia: vi.fn<(data?: Date | string) => Date>(),
}));

const contexto: ContextoOperacao = {
  id_usuario: "user-1",
  id_titular: "user-1",
  tipo_titular: "CONTA_EMPRESA",
  id_empresa: "emp-1",
  perfil: "EMPRESA",
  id_pdv: null,
  id_chave_api: null,
  id_agente: null,
  origem: "WEB",
  correlation_id: "corr-1",
  permitir_outbound_whatsapp: true,
};

const HOJE = new Date("2026-12-01T00:00:00.000Z");
const PERIODO_INICIAL = new Date("2026-11-01T00:00:00.000Z");
const PERIODO_FINAL = new Date("2026-11-30T00:00:00.000Z");

function resumoAggMock(overrides: Record<string, unknown> = {}) {
  return {
    totalRecebido: 0,
    totalAtrasado: 0,
    totalEmAberto: 0,
    totalRecebidoPeriodo: 0,
    quantidadeRecebidas: 0,
    quantidadePendentes: 0,
    quantidadeAtrasadas: 0,
    quantidadeMonitoradas: 0,
    quantidadeCanceladas: 0,
    totalCancelado: 0,
    quantidadeAbortadas: 0,
    totalAbortado: 0,
    quantidadePerdidas: 0,
    totalPerdido: 0,
    parcelasVencendo7Dias: 0,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(inicioDoDia).mockReturnValue(HOJE);
  vi.mocked(consultarResumoAgregado).mockResolvedValue(resumoAggMock({ totalRecebidoPeriodo: 2400.5 }));
  vi.mocked(consultarBucketsMensais).mockResolvedValue([]);
  vi.mocked(consultarCarteiraPorLead).mockResolvedValue({
    grupoAtraso: [],
    grupoAguardando: [],
    grupoPagasPeriodo: [],
  });
  vi.mocked(consultarTotalRecebidoAnterior).mockResolvedValue(0);
  vi.mocked(prisma.parcela.groupBy).mockResolvedValue([]);
  vi.mocked(prisma.funcionario.findMany).mockResolvedValue([
    { id: "f1", nome: "Ana", pdv: { id: "p1", nome: "PDV 1" } },
    { id: "f2", nome: "Ben", pdv: { id: "p2", nome: "PDV 2" } },
  ]);
  vi.mocked(prisma.lead.findMany).mockResolvedValue([]);
  vi.mocked(montarCarteira).mockReturnValue([]);
  vi.mocked(lerCacheRecebimentos).mockReturnValue(null);
  vi.mocked(consultarRecebidosPorFuncionario).mockResolvedValue([
    { id_funcionario: "f1", recebidos_valor: 1500.5, recebidos_quantidade: 3 },
    { id_funcionario: "f2", recebidos_valor: 900, recebidos_quantidade: 2 },
  ]);
});

describe("obterRecebimentos — total_por_funcionario", () => {
  it("expõe array ordenado desc por valor com nomes dos responsáveis, sem consulta extra", async () => {
    const resultado = await obterRecebimentos(contexto, {
      data_inicial: "2026-11-01",
      data_final: "2026-11-30",
    });
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) throw new Error("resultado deve ser ok");
    expect(resultado.dados.total_por_funcionario).toEqual([
      { id_funcionario: "f1", nome: "Ana", recebidos_valor: 1500.5, recebidos_quantidade: 3 },
      { id_funcionario: "f2", nome: "Ben", recebidos_valor: 900, recebidos_quantidade: 2 },
    ]);
    // Período chega na consulta agregada com a mesma janela do resumo
    const chamada = vi.mocked(consultarRecebidosPorFuncionario).mock.calls[0];
    expect(chamada?.[0]).toBe(prisma);
    expect(chamada?.[1]?.idEmpresa).toBe("emp-1");
    expect(chamada?.[1]?.dataInicial.getTime()).toBe(PERIODO_INICIAL.getTime());
    expect(chamada?.[1]?.dataFinal.getTime()).toBe(PERIODO_FINAL.getTime());
    expect(chamada?.[1]?.idFuncionario ?? null).toBeNull();
    expect(chamada?.[1]?.idPdv ?? null).toBeNull();
  });

  it("funcionário ausente de opcoes.responsaveis recebe nome null", async () => {
    vi.mocked(consultarRecebidosPorFuncionario).mockResolvedValue([
      { id_funcionario: "f9", recebidos_valor: 1000, recebidos_quantidade: 1 },
    ]);
    const resultado = await obterRecebimentos(contexto, {});
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) throw new Error("resultado deve ser ok");
    expect(resultado.dados.total_por_funcionario).toEqual([
      { id_funcionario: "f9", nome: null, recebidos_valor: 1000, recebidos_quantidade: 1 },
    ]);
  });

  it("sem recebimentos no período/filtros, array vazio", async () => {
    vi.mocked(consultarRecebidosPorFuncionario).mockResolvedValue([]);
    const resultado = await obterRecebimentos(contexto, {});
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) throw new Error("resultado deve ser ok");
    expect(resultado.dados.total_por_funcionario).toEqual([]);
  });

  it("com id_funcionario no filtro, passa o filtro e traz no máximo esse funcionário", async () => {
    vi.mocked(consultarRecebidosPorFuncionario).mockResolvedValue([
      { id_funcionario: "f2", recebidos_valor: 900, recebidos_quantidade: 2 },
    ]);
    const resultado = await obterRecebimentos(contexto, {
      data_inicial: "2026-11-01",
      data_final: "2026-11-30",
      id_funcionario: "f2",
    });
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) throw new Error("resultado deve ser ok");
    const chamada = vi.mocked(consultarRecebidosPorFuncionario).mock.calls[0];
    expect(chamada[1].idFuncionario).toBe("f2");
    expect(resultado.dados.total_por_funcionario).toHaveLength(1);
    expect(resultado.dados.total_por_funcionario[0]?.id_funcionario).toBe("f2");
  });

  it("consultarCarteiraRecebimentos com pagina/limite fatia a carteira e preserva o total global", async () => {
    vi.mocked(montarCarteira).mockReturnValue([
      { id_lead: "l1" }, { id_lead: "l2" }, { id_lead: "l3" },
    ] as never);
    const resultado = await consultarCarteiraRecebimentos(contexto, { pagina: 2, limite: 2 });
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) throw new Error("resultado deve ser ok");
    expect(resultado.dados.carteira).toEqual([{ id_lead: "l3" }]);
    expect(resultado.dados).toMatchObject({ total: 3, pagina: 2, limite: 2, total_paginas: 2, tem_mais: false });
  });

  it("consultarCarteiraRecebimentos sem paginação devolve a carteira completa (legado)", async () => {
    vi.mocked(montarCarteira).mockReturnValue([{ id_lead: "l1" }] as never);
    const resultado = await consultarCarteiraRecebimentos(contexto, {});
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) throw new Error("resultado deve ser ok");
    expect(resultado.dados.carteira).toHaveLength(1);
    expect(resultado.dados).not.toHaveProperty("total_paginas");
  });

  it("resumirRecebimentos repassa total_por_funcionario ao Lab Chat", async () => {
    const resultado = await resumirRecebimentos(contexto, {});
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) throw new Error("resultado deve ser ok");
    expect(resultado.dados).toHaveProperty("total_por_funcionario");
    expect(Array.isArray(resultado.dados.total_por_funcionario)).toBe(true);
    expect(resultado.dados.resumo).toBeDefined();
    expect(resultado.dados.graficos).toBeDefined();
    expect(resultado.dados.filtrosAplicados).toBeDefined();
  });
});
