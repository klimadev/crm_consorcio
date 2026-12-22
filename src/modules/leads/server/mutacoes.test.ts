import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoOperacao } from "@/lib/dominio";
import { esquemaAtualizarLead } from "@/lib/validacoes";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    lead: { findFirst: vi.fn<any>(), findUnique: vi.fn<any>(), create: vi.fn<any>(), update: vi.fn<any>(), delete: vi.fn<any>() },
    estagioFunil: { findFirst: vi.fn<any>() },
    funcionario: { findFirst: vi.fn<any>(), count: vi.fn<any>() },
  },
}));
vi.mock("@/lib/permissoes", () => ({
  whereLeadsPorPerfil: vi.fn<any>(),
  podeGerenciarRecursoNoPdv: vi.fn<any>(),
  podeAprovarLead: vi.fn<any>(),
}));

import { prisma } from "@/lib/prisma";
import { whereLeadsPorPerfil, podeAprovarLead, podeGerenciarRecursoNoPdv } from "@/lib/permissoes";
import { atualizarLead, criarLead } from "./mutacoes";

const contexto: ContextoOperacao = {
  id_usuario: "admin-1",
  id_titular: "emp-1",
  tipo_titular: "CONTA_EMPRESA",
  id_empresa: "emp-1",
  perfil: "EMPRESA",
  id_pdv: null,
  id_chave_api: "key-1",
  id_agente: null,
  origem: "MCP",
  correlation_id: "corr-1",
  permitir_outbound_whatsapp: false,
};

describe("mutações de lead no núcleo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(whereLeadsPorPerfil).mockResolvedValue({ id_empresa: "emp-1" });
    vi.mocked(podeGerenciarRecursoNoPdv).mockReturnValue(true);
    vi.mocked(podeAprovarLead).mockReturnValue(true);
  });

  it("cria no tenant com dados normalizados", async () => {
    vi.mocked(prisma.estagioFunil.findFirst).mockResolvedValue({ id: "est-1", tipo: "ABERTO" } as never);
    vi.mocked(prisma.funcionario.findFirst).mockResolvedValue({ id: "func-1", id_pdv: "pdv-1" } as never);
    vi.mocked(prisma.lead.create).mockResolvedValue({ id: "lead-1" } as never);

    const resultado = await criarLead.executar(contexto, {
      nome: "  Lead Teste  ",
      telefone: " 11999999999 ",
      valor_consorcio: 1000,
      id_estagio: "est-1",
      id_funcionario: "func-1",
    });

    expect(resultado).toEqual({ ok: true, dados: { lead: { id: "lead-1" } } });
    expect(prisma.lead.create).toHaveBeenCalledWith({ data: {
      id_empresa: "emp-1",
      id_estagio: "est-1",
      id_funcionario: "func-1",
      nome: "Lead Teste",
      telefone: "11999999999",
      valor_consorcio: 1000,
      origem: "MANUAL",
    } });
  });

  it("impede criação direta em estágio GANHO", async () => {
    vi.mocked(prisma.estagioFunil.findFirst).mockResolvedValue({ id: "est-ganho", tipo: "GANHO" } as never);
    vi.mocked(prisma.funcionario.findFirst).mockResolvedValue({ id: "func-1", id_pdv: "pdv-1" } as never);
    const resultado = await criarLead.executar(contexto, {
      nome: "Lead Teste", telefone: "11999999999", valor_consorcio: 1000,
      id_estagio: "est-ganho", id_funcionario: "func-1",
    });
    expect(resultado).toMatchObject({ ok: false, codigo: "VALIDACAO" });
    expect(prisma.lead.create).not.toHaveBeenCalled();
  });

  it.each(["EMPRESA", "GERENTE"] as const)("%s exige id_funcionario explícito ao criar lead", async (perfil) => {
    const resultado = await criarLead.executar(
      { ...contexto, perfil, id_pdv: perfil === "GERENTE" ? "pdv-1" : null },
      { nome: "Lead Teste", telefone: "11999999999", valor_consorcio: 1000, id_estagio: "est-1" },
    );

    expect(resultado).toEqual({ ok: false, codigo: "VALIDACAO", erro: "Funcionario obrigatorio." });
    expect(prisma.funcionario.findFirst).not.toHaveBeenCalled();
    expect(prisma.lead.create).not.toHaveBeenCalled();
  });

  it("COLABORADOR cria somente para si sem precisar informar id_funcionario", async () => {
    vi.mocked(prisma.estagioFunil.findFirst).mockResolvedValue({ id: "est-1", tipo: "ABERTO" } as never);
    vi.mocked(prisma.funcionario.findFirst).mockResolvedValue({ id: "colab-1", id_pdv: "pdv-1" } as never);
    vi.mocked(prisma.lead.create).mockResolvedValue({ id: "lead-1" } as never);

    const resultado = await criarLead.executar(
      { ...contexto, perfil: "COLABORADOR", id_usuario: "colab-1", id_pdv: "pdv-1" },
      { nome: "Lead Teste", telefone: "11999999999", valor_consorcio: 1000, id_estagio: "est-1" },
    );

    expect(resultado).toMatchObject({ ok: true });
    expect(prisma.lead.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ id_funcionario: "colab-1", id_empresa: "emp-1" }),
    }));
  });

  it("COLABORADOR não atualiza observações de lead apenas destinado em transferência pendente", async () => {
    vi.mocked(whereLeadsPorPerfil).mockResolvedValue({
      id_empresa: "emp-1",
      OR: [{ id_funcionario: "colab-1" }, { id: { in: ["lead-transferencia"] } }],
    } as never);
    vi.mocked(prisma.lead.findFirst).mockResolvedValue(null);

    const resultado = await atualizarLead.executar(
      { ...contexto, perfil: "COLABORADOR", id_usuario: "colab-1" },
      { id: "lead-transferencia", observacoes: "Não posso assumir ainda" },
    );

    expect(resultado).toMatchObject({ ok: false, codigo: "NAO_ENCONTRADO" });
    expect(prisma.lead.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "lead-transferencia", id_empresa: "emp-1", id_funcionario: "colab-1" },
    }));
    expect(prisma.lead.update).not.toHaveBeenCalled();
  });

  it("atualiza observações sem reatribuir o responsável quando o campo não foi enviado", async () => {
    vi.mocked(prisma.lead.findFirst).mockResolvedValue({
      id: "lead-1",
      id_funcionario: "colab-1",
      estagio: { tipo: "ABERTO" },
      funcionario: { id_pdv: "pdv-1", pdv: null },
    } as never);
    vi.mocked(prisma.lead.update).mockResolvedValue({
      id: "lead-1",
      id_funcionario: "func-origem",
      funcionario: { id_pdv: "pdv-1", pdv: null },
    } as never);
    vi.mocked(prisma.lead.findUnique).mockResolvedValue({ _count: { parcelas: 0 } } as never);

    const resultado = await atualizarLead.executar(
      { ...contexto, perfil: "COLABORADOR", id_usuario: "colab-1" },
      { id: "lead-1", observacoes: "Somente observação" },
    );

    expect(resultado.ok).toBe(true);
    expect(prisma.lead.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ id_funcionario: undefined }),
    }));
  });

  it("aceita caminho local /uploads (UUID novo ou legado) e links http(s) .pdf; rejeita demais casos", () => {
    const uuid = "550e8400-e29b-41d4-a716-446655440000";
    for (const url of [
      `/uploads/${uuid}.pdf`,
      "/uploads/1717000000000-8s3k2jxs9.pdf",
      "https://crm.exemplo.com/uploads/documento.pdf",
      "https://exemplo.com/doc.pdf",
      "http://exemplo.com/doc.pdf",
      null,
    ]) {
      expect(esquemaAtualizarLead.safeParse({ documento_aprovacao_url: url }).success).toBe(true);
    }
    for (const url of [
      "",
      "/",
      "/documentos/aprovacao.pdf",
      `/uploads/${uuid}.png`,
      "/uploads/../escrita.pdf",
      "/uploads/arquivo",
      "https://exemplo.com/doc.png",
      "ftp://exemplo.com/doc.pdf",
      "documento.pdf",
    ]) {
      expect(esquemaAtualizarLead.safeParse({ documento_aprovacao_url: url }).success).toBe(false);
    }
  });

  it("não permite alterar data de venda fora de EMPRESA", async () => {
    vi.mocked(prisma.lead.findFirst).mockResolvedValue({
      id: "lead-1",
      id_funcionario: "func-1",
      estagio: { tipo: "GANHO" },
      funcionario: { id_pdv: "pdv-1", pdv: null },
      aprovado_em: new Date("2026-01-01"),
    } as never);

    const resultado = await atualizarLead.executar(
      { ...contexto, perfil: "GERENTE", id_pdv: "pdv-1" },
      { id: "lead-1", data_venda: "2026-01-02" },
    );

    expect(resultado).toMatchObject({ ok: false, codigo: "SEM_PERMISSAO" });
    expect(prisma.lead.update).not.toHaveBeenCalled();
  });
});
