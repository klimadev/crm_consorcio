import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoOperacao } from "@/lib/dominio";

vi.mock("@/lib/prisma", () => ({
  prisma: { lead: { findFirst: vi.fn<any>(), findMany: vi.fn<any>() } },
}));
vi.mock("@/lib/permissoes", () => ({ whereLeadsPorPerfil: vi.fn<any>() }));
vi.mock("@/lib/pendencias-dinamicas", () => ({
  detectarPendenciasDinamicas: vi.fn<any>(),
  detectarPendenciasDinamicasLead: vi.fn<any>(),
}));

import { prisma } from "@/lib/prisma";
import { whereLeadsPorPerfil } from "@/lib/permissoes";
import { detectarPendenciasDinamicas, detectarPendenciasDinamicasLead } from "@/lib/pendencias-dinamicas";
import { pendenciasOperacoes } from "./operacoes";

const contexto: ContextoOperacao = {
  id_usuario: "colab-1", id_titular: "colab-1", tipo_titular: "FUNCIONARIO",
  id_empresa: "emp-1", perfil: "COLABORADOR", id_pdv: "pdv-1",
  id_chave_api: null, id_agente: null, origem: "MCP", correlation_id: "corr-1",
  permitir_outbound_whatsapp: false,
};

describe("operações de pendências", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(whereLeadsPorPerfil).mockResolvedValue({ id_empresa: "emp-1" });
  });

  it("lista somente o escopo retornado pelo guard e enriquece os leads", async () => {
    vi.mocked(whereLeadsPorPerfil).mockResolvedValue({ id_funcionario: "colab-1" });
    vi.mocked(detectarPendenciasDinamicas).mockResolvedValue([{ id_lead: "lead-1" }] as never);
    vi.mocked(prisma.lead.findMany).mockResolvedValue([{ id: "lead-1", nome: "Lead" }] as never);

    const resultado = await pendenciasOperacoes.listar.executar(contexto, {});

    expect(resultado).toEqual({ ok: true, dados: { pendencias: [{ id_lead: "lead-1", lead: { id: "lead-1", nome: "Lead" } }], total: 1 } });
    expect(detectarPendenciasDinamicas).toHaveBeenCalledWith("emp-1", "colab-1", { id_funcionario: "colab-1" });
  });

  it("com pagina/limite pagina a lista enriquecida e preserva o total", async () => {
    vi.mocked(detectarPendenciasDinamicas).mockResolvedValue([
      { id: "p1", id_lead: "lead-1" }, { id: "p2", id_lead: "lead-2" }, { id: "p3", id_lead: "lead-3" },
    ] as never);
    vi.mocked(prisma.lead.findMany).mockResolvedValue([
      { id: "lead-1", nome: "Um" }, { id: "lead-2", nome: "Dois" }, { id: "lead-3", nome: "Três" },
    ] as never);
    const resultado = await pendenciasOperacoes.listar.executar(contexto, { pagina: 2, limite: 2 });
    expect(resultado).toMatchObject({ ok: true, dados: { total: 3, pagina: 2, limite: 2, total_paginas: 2, tem_mais: false, pendencias: [{ id: "p3" }] } });
  });

  it("nega pendências de lead de outro colaborador", async () => {
    vi.mocked(prisma.lead.findFirst).mockResolvedValue({ id: "lead-2", id_funcionario: "outro" } as never);
    const resultado = await pendenciasOperacoes.listarPorLead.executar(contexto, { leadId: "lead-2" });
    expect(resultado).toMatchObject({ ok: false, codigo: "SEM_PERMISSAO" });
    expect(detectarPendenciasDinamicasLead).not.toHaveBeenCalled();
  });

  it("GERENTE consulta pendências do lead dentro do escopo do guard", async () => {
    const escopo = { id_empresa: "emp-1", id_funcionario: { in: ["colab-do-pdv"] } };
    vi.mocked(whereLeadsPorPerfil).mockResolvedValue(escopo);
    vi.mocked(prisma.lead.findFirst).mockResolvedValue(null);
    const resultado = await pendenciasOperacoes.listarPorLead.executar({ ...contexto, perfil: "GERENTE", id_usuario: "ger-1" }, { leadId: "lead-externo" });
    expect(resultado).toMatchObject({ ok: false, codigo: "NAO_ENCONTRADO" });
    expect(prisma.lead.findFirst).toHaveBeenCalledWith({ where: { AND: [{ id: "lead-externo", id_empresa: "emp-1" }, escopo] } });
    expect(detectarPendenciasDinamicasLead).not.toHaveBeenCalled();
  });

  it("recalcula apenas como EMPRESA", async () => {
    const negado = await pendenciasOperacoes.recalcular.executar(contexto, {});
    expect(negado).toMatchObject({ ok: false, codigo: "SEM_PERMISSAO" });
  });
});
