import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoOperacao } from "@/lib/dominio";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    lead: { findFirst: vi.fn<any>() },
    produto: { findFirst: vi.fn<any>() },
    leadProduto: {
      findMany: vi.fn<any>(), findFirst: vi.fn<any>(), create: vi.fn<any>(), update: vi.fn<any>(), delete: vi.fn<any>(),
    },
  },
}));
vi.mock("@/lib/permissoes", () => ({ whereLeadsPorPerfil: vi.fn<any>() }));

import { prisma } from "@/lib/prisma";
import { whereLeadsPorPerfil } from "@/lib/permissoes";
import { anexarProdutoLead, atualizarProdutoLead, listarProdutosLead, removerProdutoLead } from "./produtos";

const contexto: ContextoOperacao = {
  id_usuario: "func-1", id_titular: "func-1", tipo_titular: "FUNCIONARIO",
  id_empresa: "emp-1", perfil: "COLABORADOR", id_pdv: "pdv-1",
  id_chave_api: "key-1", id_agente: null, origem: "MCP", correlation_id: "corr-1",
  permitir_outbound_whatsapp: false,
};

describe("produtos do lead no núcleo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(whereLeadsPorPerfil).mockResolvedValue({ id_empresa: "emp-1", id_funcionario: "func-1" } as never);
    vi.mocked(prisma.lead.findFirst).mockResolvedValue({ id: "lead-1" } as never);
  });

  it("lista somente produtos do lead visível no tenant", async () => {
    vi.mocked(prisma.leadProduto.findMany).mockResolvedValue([{ id: "lp-1" }] as never);
    const resultado = await listarProdutosLead.executar(contexto, { id: "lead-1" });
    expect(resultado).toEqual({ ok: true, dados: { produtos: [{ id: "lp-1" }] } });
    expect(prisma.leadProduto.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id_empresa: "emp-1", id_lead: "lead-1" },
    }));
  });

  it("anexa snapshot somente de produto ativo do mesmo tenant", async () => {
    vi.mocked(prisma.produto.findFirst).mockResolvedValue({ id: "prod-1", nome: "Produto", schema_layout: "{}" } as never);
    vi.mocked(prisma.leadProduto.create).mockResolvedValue({ id: "lp-1" } as never);
    const resultado = await anexarProdutoLead.executar(contexto, {
      id: "lead-1", id_produto: "prod-1", valores_layout: { campo: "valor" },
    });
    expect(resultado).toMatchObject({ ok: true, dados: { produto: { id: "lp-1" } } });
    expect(prisma.produto.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "prod-1", id_empresa: "emp-1", ativo: true },
    }));
  });

  it("não atualiza vínculo de outro lead ou tenant", async () => {
    vi.mocked(prisma.leadProduto.findFirst).mockResolvedValue(null);
    const resultado = await atualizarProdutoLead.executar(contexto, {
      id: "lead-1", leadProdutoId: "lp-2", observacoes: "não autorizado",
    });
    expect(resultado).toMatchObject({ ok: false, codigo: "NAO_ENCONTRADO" });
    expect(prisma.leadProduto.update).not.toHaveBeenCalled();
  });

  it("remove somente vínculo previamente encontrado no escopo", async () => {
    vi.mocked(prisma.leadProduto.findFirst).mockResolvedValue({ id: "lp-1" } as never);
    const resultado = await removerProdutoLead.executar(contexto, { id: "lead-1", leadProdutoId: "lp-1" });
    expect(resultado).toEqual({ ok: true, dados: { ok: true } });
    expect(prisma.leadProduto.delete).toHaveBeenCalledWith({ where: { id: "lp-1" } });
  });

  it("falha fechado quando o lead não é visível", async () => {
    vi.mocked(prisma.lead.findFirst).mockResolvedValue(null);
    const resultado = await listarProdutosLead.executar(contexto, { id: "lead-2" });
    expect(resultado).toMatchObject({ ok: false, codigo: "NAO_ENCONTRADO" });
    expect(prisma.leadProduto.findMany).not.toHaveBeenCalled();
  });
});
