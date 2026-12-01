import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoOperacao } from "@/lib/dominio";

vi.mock("bcryptjs", () => ({ default: { hash: vi.fn<(...args: never[]) => unknown>().mockResolvedValue("hash") } }));
vi.mock("@/lib/prisma", () => ({ prisma: {
  funcionario: { count: vi.fn<(...args: never[]) => unknown>(), findMany: vi.fn<(...args: never[]) => unknown>(), findFirst: vi.fn<(...args: never[]) => unknown>(), create: vi.fn<(...args: never[]) => unknown>(), update: vi.fn<(...args: never[]) => unknown>(), updateMany: vi.fn<(...args: never[]) => unknown>() },
  pdv: { findFirst: vi.fn<(...args: never[]) => unknown>() }, lead: { count: vi.fn<(...args: never[]) => unknown>(), updateMany: vi.fn<(...args: never[]) => unknown>() },
  auditoriaEquipe: { create: vi.fn<(...args: never[]) => unknown>(), createMany: vi.fn<(...args: never[]) => unknown>() }, reatribuicaoFuncionario: { create: vi.fn<(...args: never[]) => unknown>() },
  $transaction: vi.fn<(...args: never[]) => unknown>(),
} }));
import { prisma } from "@/lib/prisma";
import { equipeOperacoes } from "./operacoes";

const contexto: ContextoOperacao = {
  id_usuario: "ger-1", id_titular: "ger-1", tipo_titular: "FUNCIONARIO", id_empresa: "emp-1",
  perfil: "GERENTE", id_pdv: "pdv-1", id_chave_api: "key-1", id_agente: null, origem: "MCP",
  correlation_id: "corr-1", permitir_outbound_whatsapp: false,
};

describe("operações de equipe", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lista funcionários por seleção segura, sem senha_hash", async () => {
    vi.mocked(prisma.funcionario.findMany).mockResolvedValue([]);
    const resultado = await equipeOperacoes.listar.executar(contexto, {});
    expect(resultado).toMatchObject({ ok: true, dados: { funcionarios: [] } });
    expect(prisma.funcionario.findMany).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.not.objectContaining({ senha_hash: true }),
    }));
  });

  it("cria sem serializar senha_hash, inclusive para resposta idempotente", async () => {
    vi.mocked(prisma.pdv.findFirst).mockResolvedValue({ id: "pdv-1" } as never);
    vi.mocked(prisma.funcionario.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.funcionario.create).mockResolvedValue({ id: "f-1", nome: "Novo", email: "n@e.com" } as never);
    const resultado = await equipeOperacoes.criar.executar(contexto, { nome: "Novo", email: "n@e.com", senha: "123456", cargo: "COLABORADOR", id_pdv: "pdv-1" });
    expect(resultado).toEqual({ ok: true, dados: { funcionario: { id: "f-1", nome: "Novo", email: "n@e.com" } } });
    expect(JSON.stringify(resultado)).not.toContain("senha_hash");
    expect(prisma.funcionario.create).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.not.objectContaining({ senha_hash: true }),
    }));
  });

  it("GERENTE não cria outro GERENTE", async () => {
    const resultado = await equipeOperacoes.criar.executar(contexto, { nome: "Novo", email: "n@e.com", senha: "123456", cargo: "GERENTE", id_pdv: "pdv-1" });
    expect(resultado).toMatchObject({ ok: false, codigo: "SEM_PERMISSAO" });
    expect(prisma.funcionario.create).not.toHaveBeenCalled();
  });

  it("GERENTE não move colaborador para outro PDV em lote", async () => {
    vi.mocked(prisma.pdv.findFirst).mockResolvedValue({ id: "pdv-2" } as never);
    vi.mocked(prisma.funcionario.findMany).mockResolvedValue([{ id: "f-1", cargo: "COLABORADOR", id_pdv: "pdv-1", ativo: true }] as never);
    const resultado = await equipeOperacoes.lote.executar(contexto, { acao: "ALTERAR_PDV", ids: ["f-1"], id_pdv: "pdv-2" });
    expect(resultado).toMatchObject({ ok: false, codigo: "SEM_PERMISSAO", erro: "Gerentes nao podem mover colaboradores para outro PDV." });
  });

  it("inativa e reatribui leads na mesma transação", async () => {
    vi.mocked(prisma.funcionario.findFirst)
      .mockResolvedValueOnce({ id: "f-1", nome: "Origem", ativo: true, id_pdv: "pdv-1" } as never)
      .mockResolvedValueOnce({ id: "f-2", nome: "Destino", ativo: true, id_pdv: "pdv-1" } as never);
    vi.mocked(prisma.lead.count).mockResolvedValue(3);
    const tx = { lead: { updateMany: vi.fn<(...args: never[]) => unknown>() }, funcionario: { updateMany: vi.fn<(...args: never[]) => unknown>() }, reatribuicaoFuncionario: { create: vi.fn<(...args: never[]) => unknown>() }, auditoriaEquipe: { createMany: vi.fn<(...args: never[]) => unknown>() } };
    vi.mocked(prisma.$transaction).mockImplementation(async (callback) => callback(tx as never));
    const resultado = await equipeOperacoes.inativar.executar(contexto, { id: "f-1", id_funcionario_destino: "f-2" });
    expect(resultado).toEqual({ ok: true, dados: { ok: true, leads_reatribuidos: 3 } });
    expect(tx.lead.updateMany).toHaveBeenCalledWith({ where: { id_empresa: "emp-1", id_funcionario: "f-1" }, data: { id_funcionario: "f-2" } });
    expect(tx.funcionario.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ ativo: false }) }));
  });

  it("não permite inativar para destino de outro PDV", async () => {
    vi.mocked(prisma.funcionario.findFirst)
      .mockResolvedValueOnce({ id: "f-1", nome: "Origem", ativo: true, id_pdv: "pdv-1" } as never)
      .mockResolvedValueOnce({ id: "f-2", nome: "Destino", ativo: true, id_pdv: "pdv-2" } as never);
    const resultado = await equipeOperacoes.inativar.executar(contexto, { id: "f-1", id_funcionario_destino: "f-2" });
    expect(resultado).toMatchObject({ ok: false, codigo: "VALIDACAO" });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
