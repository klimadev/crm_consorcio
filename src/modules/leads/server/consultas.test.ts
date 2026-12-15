import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoOperacao } from "@/lib/dominio";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    estagioFunil: { findMany: vi.fn<any>(), count: vi.fn<any>() },
    lead: { findMany: vi.fn<any>(), findFirst: vi.fn<any>(), count: vi.fn<any>() },
    funcionario: { findMany: vi.fn<any>() },
    pdv: { findMany: vi.fn<any>() },
  },
}));
vi.mock("@/lib/permissoes", () => ({ whereLeadsPorPerfil: vi.fn<any>() }));
vi.mock("@/lib/estagios-fixos", () => ({ garantirEstagiosFixosEmpresa: vi.fn<any>() }));
vi.mock("@/lib/analise-inteligente/engine", () => ({ analisarLeads: vi.fn<any>() }));

import { prisma } from "@/lib/prisma";
import { whereLeadsPorPerfil } from "@/lib/permissoes";
import { garantirEstagiosFixosEmpresa } from "@/lib/estagios-fixos";
import { analisarLeads } from "@/lib/analise-inteligente/engine";
import { listarEstagios, listarLeads, obterLead, sincronizarLeads } from "./consultas";

const contexto: ContextoOperacao = {
  id_usuario: "colab-1",
  id_titular: "colab-1",
  tipo_titular: "FUNCIONARIO",
  id_empresa: "emp-1",
  perfil: "COLABORADOR",
  id_pdv: "pdv-1",
  id_chave_api: "key-1",
  id_agente: null,
  origem: "MCP",
  correlation_id: "corr-1",
  permitir_outbound_whatsapp: false,
};

describe("listagem de leads no núcleo", () => {
  beforeEach(() => vi.clearAllMocks());

  it("usa o escopo canônico e preserva o enriquecimento do board", async () => {
    vi.mocked(whereLeadsPorPerfil).mockResolvedValue({ id_empresa: "emp-1", id_funcionario: "colab-1" } as never);
    vi.mocked(prisma.estagioFunil.findMany).mockResolvedValue([{ id: "est-1" }] as never);
    vi.mocked(prisma.lead.findMany).mockResolvedValue([{
      id: "lead-1",
      funcionario: { id_pdv: "pdv-1", pdv: { id: "pdv-1", nome: "PDV" } },
      _count: { parcelas: 2 },
      transferencias: [],
    }] as never);
    vi.mocked(prisma.funcionario.findMany)
      .mockResolvedValueOnce([{ id: "colab-1", nome: "Colaborador" }] as never)
      .mockResolvedValueOnce([{ nome: "Gerente", id_pdv: "pdv-1" }] as never);
    vi.mocked(prisma.pdv.findMany).mockResolvedValue([]);
    vi.mocked(analisarLeads).mockResolvedValue({
      premium: true,
      alerts: [{ leadId: "lead-1", tipo: "ALTO_VALOR" }],
    } as never);
    vi.mocked(prisma.lead.count).mockResolvedValue(1);

    const resultado = await listarLeads.executar(contexto, {});

    expect(garantirEstagiosFixosEmpresa).not.toHaveBeenCalled();
    expect(prisma.lead.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id_empresa: "emp-1", id_funcionario: "colab-1" },
    }));
    expect(prisma.lead.count).toHaveBeenCalledWith({
      where: { id_empresa: "emp-1", id_funcionario: "colab-1" },
    });
    expect(resultado).toMatchObject({
      ok: true,
      dados: {
        total: 1,
        pagina: 1,
        limite: 50,
        tem_mais: false,
        leads: [expect.objectContaining({
          id: "lead-1",
          gestores: [{ nome: "Gerente" }],
          quantidade_parcelas: 2,
          alerta_premium: { leadId: "lead-1", tipo: "ALTO_VALOR" },
        })],
      },
    });
  });

  it("todos=1 devolve o snapshot completo sem take/skip e gestores em uma única query em lote", async () => {
    vi.mocked(whereLeadsPorPerfil).mockResolvedValue({ id_empresa: "emp-1" } as never);
    vi.mocked(prisma.estagioFunil.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.lead.count).mockResolvedValue(2);
    vi.mocked(prisma.lead.findMany).mockResolvedValue([
      { id: "lead-1", funcionario: { id_pdv: "pdv-1", pdv: { id: "pdv-1", nome: "PDV A" } }, _count: { parcelas: 0 }, transferencias: [] },
      { id: "lead-2", funcionario: { id_pdv: "pdv-1", pdv: { id: "pdv-1", nome: "PDV A" } }, _count: { parcelas: 1 }, transferencias: [] },
    ] as never);
    vi.mocked(prisma.funcionario.findMany)
      .mockResolvedValueOnce([{ id: "colab-1", nome: "Colaborador" }] as never)
      .mockResolvedValueOnce([{ nome: "Gerente", id_pdv: "pdv-1" }] as never);
    vi.mocked(prisma.pdv.findMany).mockResolvedValue([] as never);
    vi.mocked(analisarLeads).mockResolvedValue(null as never);

    const resultado = await listarLeads.executar(contexto, { todos: "1" });

    const chamadaLeads = vi.mocked(prisma.lead.findMany).mock.calls[0][0] as Record<string, unknown>;
    expect(chamadaLeads).not.toHaveProperty("take");
    expect(chamadaLeads).not.toHaveProperty("skip");
    // Um lote de gestores para o PDV (não um findMany por lead)
    expect(prisma.funcionario.findMany).toHaveBeenCalledTimes(2);
    expect(prisma.funcionario.findMany).toHaveBeenLastCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id_pdv: { in: ["pdv-1"] }, cargo: "GERENTE" }),
    }));
    // Análise premium restrita ao recorte carregado
    expect(analisarLeads).toHaveBeenCalledWith("emp-1", { idsLeads: ["lead-1", "lead-2"] });
    expect(resultado).toMatchObject({
      ok: true,
      dados: { total: 2, pagina: 1, total_paginas: 1, tem_mais: false },
    });
    if (!resultado.ok || !("leads" in resultado.dados) || !Array.isArray(resultado.dados.leads)) throw new Error("dados sem leads");
    expect(resultado.dados.leads).toHaveLength(2);
    expect(resultado.dados.leads[0]).toMatchObject({ gestores: [{ nome: "Gerente" }] });
  });

  it("respeita limite de paginação e devolve total real do escopo", async () => {
    vi.mocked(whereLeadsPorPerfil).mockResolvedValue({ id_empresa: "emp-1" } as never);
    vi.mocked(prisma.estagioFunil.findMany).mockResolvedValue([]);
    vi.mocked(prisma.lead.count).mockResolvedValue(949);
    const vinteECinco = Array.from({ length: 25 }, (_, i) => ({
      id: `lead-${i + 1}`,
      funcionario: { id_pdv: null, pdv: null },
      _count: { parcelas: 0 },
      transferencias: [],
    }));
    vi.mocked(prisma.lead.findMany).mockResolvedValue(vinteECinco as never);
    vi.mocked(prisma.funcionario.findMany).mockResolvedValue([]);
    vi.mocked(prisma.pdv.findMany).mockResolvedValue([]);
    vi.mocked(analisarLeads).mockResolvedValue(null as never);

    const resultado = await listarLeads.executar(contexto, { limite: 10, pagina: 2 });

    expect(prisma.lead.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ take: 10, skip: 10, where: { id_empresa: "emp-1" } }),
    );
    expect(prisma.lead.count).toHaveBeenCalledWith({ where: { id_empresa: "emp-1" } });
    expect(resultado).toMatchObject({
      ok: true,
      dados: {
        total: 949,
        pagina: 2,
        limite: 10,
        tem_mais: true,
      },
    });
    expect(resultado.dados).toMatchObject({ leads: vinteECinco });
    const dados = resultado.dados;
    if (dados && typeof dados === "object" && "leads" in dados && Array.isArray(dados.leads)) {
      expect(dados.leads).toHaveLength(25);
    } else {
      throw new Error("dados nao contem leads");
    }
  });

  it("filtra parados com dias_parados_minimo: total e listagem usam o mesmo where", async () => {
    vi.mocked(whereLeadsPorPerfil).mockResolvedValue({ id_empresa: "emp-1" } as never);
    vi.mocked(prisma.estagioFunil.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.lead.count).mockResolvedValue(562);
    vi.mocked(prisma.lead.findMany).mockResolvedValue([{
      id: "lead-1",
      atualizado_em: new Date(Date.now() - 10 * 86_400_000),
      funcionario: { id_pdv: null, pdv: null },
      _count: { parcelas: 0 },
      transferencias: [],
    }] as never);
    vi.mocked(prisma.funcionario.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.pdv.findMany).mockResolvedValue([] as never);
    vi.mocked(analisarLeads).mockResolvedValue(null as never);

    const resultado = await listarLeads.executar(contexto, { dias_parados_minimo: 7 });

    const whereEsperado = expect.objectContaining({
      id_empresa: "emp-1",
      atualizado_em: { lte: expect.any(Date) },
      estagio: { tipo: { notIn: ["GANHO", "PERDIDO"] } },
    });
    expect(prisma.lead.count).toHaveBeenCalledWith({ where: whereEsperado });
    expect(prisma.lead.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: whereEsperado }));
    const limiteUsado = vi.mocked(prisma.lead.count).mock.calls[0][0].where.atualizado_em.lte as Date;
    expect(Math.round((Date.now() - limiteUsado.getTime()) / 86_400_000)).toBe(7);
    expect(resultado).toMatchObject({
      ok: true,
      dados: { total: 562, leads: [expect.objectContaining({ id: "lead-1", dias_parado: 10 })] },
    });
  });

  it("sem dias_parados_minimo mantém o where de perfil intacto", async () => {
    vi.mocked(whereLeadsPorPerfil).mockResolvedValue({ id_empresa: "emp-1" } as never);
    vi.mocked(prisma.estagioFunil.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.lead.count).mockResolvedValue(0);
    vi.mocked(prisma.lead.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.funcionario.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.pdv.findMany).mockResolvedValue([] as never);
    vi.mocked(analisarLeads).mockResolvedValue(null as never);

    await listarLeads.executar(contexto, {});

    expect(prisma.lead.count).toHaveBeenCalledWith({ where: { id_empresa: "emp-1" } });
    expect(prisma.lead.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id_empresa: "emp-1" } }));
  });

  it("obtém somente lead retornado pelo escopo canônico", async () => {
    vi.mocked(whereLeadsPorPerfil).mockResolvedValue({ id_empresa: "emp-1", id_funcionario: { in: [] } } as never);
    vi.mocked(prisma.lead.findFirst).mockResolvedValue(null);
    const resultado = await obterLead.executar(contexto, { id: "lead-2" });
    expect(resultado).toMatchObject({ ok: false, codigo: "NAO_ENCONTRADO" });
    expect(prisma.lead.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "lead-2", id_empresa: "emp-1", id_funcionario: { in: [] } },
    }));
  });

  it("sync de GERENTE sem PDV falha fechado", async () => {
    vi.mocked(prisma.lead.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.lead.count).mockResolvedValue(0);
    const resultado = await sincronizarLeads.executar(
      { ...contexto, perfil: "GERENTE", id_pdv: null },
      {},
    );
    expect(resultado).toEqual({ ok: true, dados: { versao: null, total: 0 } });
    expect(prisma.lead.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id_empresa: "emp-1", id_funcionario: { in: [] } },
    }));
    expect(prisma.lead.count).toHaveBeenCalledWith({ where: { id_empresa: "emp-1", id_funcionario: { in: [] } } });
  });

  it("sync devolve total real do escopo do titular", async () => {
    vi.mocked(prisma.lead.findFirst).mockResolvedValue({ atualizado_em: "2026-12-01T00:00:00Z" });
    vi.mocked(prisma.lead.count).mockResolvedValue(42);
    const resultado = await sincronizarLeads.executar(contexto, {});
    expect(resultado).toEqual({ ok: true, dados: { versao: "2026-12-01T00:00:00Z", total: 42 } });
    expect(prisma.lead.count).toHaveBeenCalledWith(expect.objectContaining({ where: { id_empresa: "emp-1", id_funcionario: "colab-1" } }));
  });

  it("com pagina/limite pagina estágios no banco e devolve total/total_paginas", async () => {
    vi.mocked(prisma.estagioFunil.count).mockResolvedValue(12);
    vi.mocked(prisma.estagioFunil.findMany).mockResolvedValue([{ id: "est-11" }] as never);
    const resultado = await listarEstagios.executar(contexto, { pagina: 2, limite: 10 });
    expect(resultado).toEqual({ ok: true, dados: { estagios: [{ id: "est-11" }], total: 12, pagina: 2, limite: 10, total_paginas: 2, tem_mais: false } });
    expect(prisma.estagioFunil.count).toHaveBeenCalledWith({ where: { id_empresa: "emp-1" } });
    expect(prisma.estagioFunil.findMany).toHaveBeenCalledWith({ where: { id_empresa: "emp-1" }, orderBy: { ordem: "asc" }, skip: 10, take: 10 });
  });

  it("lista estágios apenas do tenant sem alterar o funil", async () => {
    vi.mocked(prisma.estagioFunil.findMany).mockResolvedValue([{ id: "est-1" }] as never);
    const resultado = await listarEstagios.executar(contexto, {});
    expect(resultado).toEqual({ ok: true, dados: { estagios: [{ id: "est-1" }] } });
    expect(garantirEstagiosFixosEmpresa).not.toHaveBeenCalled();
    expect(prisma.estagioFunil.findMany).toHaveBeenCalledWith({
      where: { id_empresa: "emp-1" },
      orderBy: { ordem: "asc" },
    });
  });
});
