import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoOperacao } from "@/lib/dominio";

vi.mock("@/lib/prisma", () => ({ prisma: { produto: { count: vi.fn<(...args: never[]) => unknown>(), findMany: vi.fn<(...args: never[]) => unknown>(), findFirst: vi.fn<(...args: never[]) => unknown>(), create: vi.fn<(...args: never[]) => unknown>(), update: vi.fn<(...args: never[]) => unknown>() } } }));
import { prisma } from "@/lib/prisma";
import { produtosOperacoes } from "./operacoes";

const contexto: ContextoOperacao = {
  id_usuario: "admin-1", id_titular: "admin-1", tipo_titular: "FUNCIONARIO", id_empresa: "emp-1",
  perfil: "EMPRESA", id_pdv: null, id_chave_api: "key-1", id_agente: null, origem: "MCP",
  correlation_id: "corr-1", permitir_outbound_whatsapp: false,
};

describe("operações de produtos", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lista apenas o catálogo da empresa", async () => {
    vi.mocked(prisma.produto.findMany).mockResolvedValue([{ id: "prod-1" }] as never);
    const resultado = await produtosOperacoes.listar.executar(contexto, {});
    expect(resultado).toEqual({ ok: true, dados: { produtos: [{ id: "prod-1" }] } });
    expect(prisma.produto.findMany).toHaveBeenCalledWith({ where: { id_empresa: "emp-1" }, orderBy: [{ ativo: "desc" }, { nome: "asc" }] });
  });

  it("não vaza produto de outra empresa", async () => {
    vi.mocked(prisma.produto.findFirst).mockResolvedValue(null);
    const resultado = await produtosOperacoes.obter.executar(contexto, { id: "prod-2" });
    expect(resultado).toMatchObject({ ok: false, codigo: "NAO_ENCONTRADO" });
  });

  it("com pagina/limite pagina no banco e devolve total/total_paginas", async () => {
    vi.mocked(prisma.produto.count).mockResolvedValue(25 as never);
    vi.mocked(prisma.produto.findMany).mockResolvedValue([{ id: "prod-21" }] as never);
    const resultado = await produtosOperacoes.listar.executar(contexto, { pagina: 3, limite: 10 });
    expect(resultado).toMatchObject({ ok: true, dados: { produtos: [{ id: "prod-21" }], total: 25, pagina: 3, limite: 10, total_paginas: 3, tem_mais: false } });
    expect(prisma.produto.count).toHaveBeenCalledWith({ where: { id_empresa: "emp-1" } });
    expect(prisma.produto.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 20, take: 10 }));
  });

  it("ordena os campos do layout ao criar", async () => {
    vi.mocked(prisma.produto.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.produto.create).mockImplementation(async ({ data }) => data as never);
    const entrada = { nome: "Produto", schema_layout: { versao: 1, campos: [
      { id: "b", tipo: "texto", label: "B", ordem: 2 }, { id: "a", tipo: "texto", label: "A", ordem: 1 },
    ] } };
    const resultado = await produtosOperacoes.criar.executar(contexto, entrada);
    expect(resultado.ok).toBe(true);
    expect(vi.mocked(prisma.produto.create).mock.calls[0][0].data.schema_layout).toBe('{"versao":1,"campos":[{"id":"a","tipo":"texto","label":"A","obrigatorio":false,"largura":"full","visivelNoResumo":true,"ordem":1},{"id":"b","tipo":"texto","label":"B","obrigatorio":false,"largura":"full","visivelNoResumo":true,"ordem":2}]}');
  });

  it("bloqueia escrita MCP de colaborador", async () => {
    const resultado = await produtosOperacoes.atualizar.executar({ ...contexto, perfil: "COLABORADOR" }, { id: "prod-1", nome: "Novo" });
    expect(resultado).toMatchObject({ ok: false, codigo: "SEM_PERMISSAO" });
  });
});
