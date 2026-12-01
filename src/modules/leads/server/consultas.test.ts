import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoOperacao } from "@/lib/dominio";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    estagioFunil: { findMany: vi.fn<any>() },
    lead: { findMany: vi.fn<any>(), findFirst: vi.fn<any>() },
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
      .mockResolvedValueOnce([{ nome: "Gerente" }] as never);
    vi.mocked(prisma.pdv.findMany).mockResolvedValue([]);
    vi.mocked(analisarLeads).mockResolvedValue({
      premium: true,
      alerts: [{ leadId: "lead-1", tipo: "ALTO_VALOR" }],
    } as never);

    const resultado = await listarLeads.executar(contexto, {});

    expect(garantirEstagiosFixosEmpresa).not.toHaveBeenCalled();
    expect(prisma.lead.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id_empresa: "emp-1", id_funcionario: "colab-1" },
    }));
    expect(resultado).toMatchObject({
      ok: true,
      dados: {
        leads: [expect.objectContaining({
          id: "lead-1",
          gestores: [{ nome: "Gerente" }],
          quantidade_parcelas: 2,
          alerta_premium: { leadId: "lead-1", tipo: "ALTO_VALOR" },
        })],
      },
    });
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
    const resultado = await sincronizarLeads.executar(
      { ...contexto, perfil: "GERENTE", id_pdv: null },
      {},
    );
    expect(resultado).toEqual({ ok: true, dados: { versao: null } });
    expect(prisma.lead.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id_empresa: "emp-1", id_funcionario: { in: [] } },
    }));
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
