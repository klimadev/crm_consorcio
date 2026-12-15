import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoOperacao } from "@/lib/dominio";

vi.mock("@/lib/prisma", () => ({ prisma: {
  pdv: { count: vi.fn<any>(), findMany: vi.fn<any>(), findFirst: vi.fn<any>(), create: vi.fn<any>(), updateMany: vi.fn<any>(), deleteMany: vi.fn<any>() },
  funcionario: { count: vi.fn<any>() }, whatsappInstancia: { findFirst: vi.fn<any>() },
} }));
import { prisma } from "@/lib/prisma";
import { pdvsOperacoes } from "./operacoes";

const contexto: ContextoOperacao = {
  id_usuario: "admin-1", id_titular: "admin-1", tipo_titular: "FUNCIONARIO", id_empresa: "emp-1",
  perfil: "EMPRESA", id_pdv: null, id_chave_api: "key-1", id_agente: null, origem: "MCP",
  correlation_id: "corr-1", permitir_outbound_whatsapp: false,
};

describe("operações de PDVs", () => {
  beforeEach(() => vi.clearAllMocks());

  it("GERENTE sem PDV recebe lista vazia", async () => {
    const resultado = await pdvsOperacoes.listar.executar({ ...contexto, perfil: "GERENTE", id_pdv: null }, {});
    expect(resultado).toEqual({ ok: true, dados: { pdvs: [] } });
    expect(prisma.pdv.findMany).not.toHaveBeenCalled();
  });

  it("COLABORADOR lista somente o próprio PDV com DTO mínimo de funcionários", async () => {
    vi.mocked(prisma.pdv.findMany).mockResolvedValue([]);
    const resultado = await pdvsOperacoes.listar.executar({ ...contexto, perfil: "COLABORADOR", id_pdv: "pdv-1" }, {});
    expect(resultado).toEqual({ ok: true, dados: { pdvs: [] } });
    expect(prisma.pdv.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id_empresa: "emp-1", id: "pdv-1" },
      select: expect.objectContaining({
        funcionarios: expect.objectContaining({ select: { id: true, nome: true, cargo: true, ativo: true } }),
      }),
    }));
  });

  it("com pagina/limite pagina no banco e devolve total/total_paginas", async () => {
    vi.mocked(prisma.pdv.count).mockResolvedValue(12);
    vi.mocked(prisma.pdv.findMany).mockResolvedValue([{ id: "pdv-11" }] as never);
    const resultado = await pdvsOperacoes.listar.executar(contexto, { pagina: 2, limite: 10 });
    expect(resultado).toMatchObject({ ok: true, dados: { pdvs: [{ id: "pdv-11" }], total: 12, pagina: 2, limite: 10, total_paginas: 2, tem_mais: false } });
    expect(prisma.pdv.count).toHaveBeenCalledWith({ where: { id_empresa: "emp-1" } });
    expect(prisma.pdv.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 10, take: 10 }));
  });

  it("COLABORADOR sem PDV recebe lista vazia", async () => {
    const resultado = await pdvsOperacoes.listar.executar({ ...contexto, perfil: "COLABORADOR", id_pdv: null }, {});
    expect(resultado).toEqual({ ok: true, dados: { pdvs: [] } });
    expect(prisma.pdv.findMany).not.toHaveBeenCalled();
  });

  it("não exclui PDV com colaboradores", async () => {
    vi.mocked(prisma.funcionario.count).mockResolvedValue(1);
    const resultado = await pdvsOperacoes.excluir.executar(contexto, { id: "pdv-1" });
    expect(resultado).toMatchObject({ ok: false, codigo: "VALIDACAO" });
    expect(prisma.pdv.deleteMany).not.toHaveBeenCalled();
  });

  it("MCP não permite GERENTE editar o próprio PDV", async () => {
    const resultado = await pdvsOperacoes.atualizar.executar({ ...contexto, perfil: "GERENTE", id_pdv: "pdv-1" }, { id: "pdv-1", nome: "Novo" });
    expect(resultado).toMatchObject({ ok: false, codigo: "SEM_PERMISSAO" });
  });

  it("WEB preserva edição do próprio PDV pelo GERENTE", async () => {
    vi.mocked(prisma.pdv.updateMany).mockResolvedValue({ count: 1 });
    const resultado = await pdvsOperacoes.atualizar.executar({ ...contexto, origem: "WEB", perfil: "GERENTE", id_pdv: "pdv-1" }, { id: "pdv-1", nome: "Novo" });
    expect(resultado).toEqual({ ok: true, dados: { ok: true } });
  });
});
