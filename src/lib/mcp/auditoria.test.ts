import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  executarComTransacaoPrisma: vi.fn<any>(async (_tx: unknown, operacao: () => Promise<unknown>) => operacao()),
  prisma: {
    auditoriaMcp: {
      create: vi.fn<any>(),
      update: vi.fn<any>(),
      findMany: vi.fn<any>(),
      deleteMany: vi.fn<any>(),
    },
    solicitacaoAprovacao: { findMany: vi.fn<any>(), deleteMany: vi.fn<any>() },
    idempotenciaMcp: { findMany: vi.fn<any>(), deleteMany: vi.fn<any>() },
    rateLimitMcp: { findMany: vi.fn<any>(), deleteMany: vi.fn<any>() },
    $transaction: vi.fn<any>(),
  },
}));

import { prisma } from "@/lib/prisma";
import {
  executarMutacaoAuditada,
  limparRetencaoMcp,
  redigirDadosSensiveis,
  registrarAuditoriaMcp,
} from "@/lib/mcp/auditoria";

const contexto = {
  id_usuario: "func-1",
  id_titular: "func-1",
  tipo_titular: "FUNCIONARIO" as const,
  id_empresa: "empresa-1",
  perfil: "COLABORADOR" as const,
  id_pdv: "pdv-1",
  id_chave_api: "key-1",
  id_agente: "agente-1",
  origem: "MCP" as const,
  correlation_id: "corr-1",
  permitir_outbound_whatsapp: false,
};

const dados = {
  tool: "crm_lead_update",
  versaoTool: 1,
  metodo: "tools/call",
  categoria: "write" as const,
  idAgenteVersao: "versao-1",
  tipoRecurso: "lead",
  idRecurso: "lead-1",
  decisao: "PERMITIDA",
};

beforeEach(() => vi.clearAllMocks());

describe("redaction e auditoria", () => {
  it("remove credenciais, payload e dados pessoais recursivamente", () => {
    const redigido = redigirDadosSensiveis({
      authorization: "Bearer mcp_abcdef123456_segredo",
      api_key: "valor-opaco",
      hash_segredo: "hash-completo",
      nested: {
        telefone: "+55 11 99999-9999",
        prompt: "texto integral",
        campo: "Authorization: Bearer abcdef; CPF 123.456.789-00",
      },
      campos_alterados: ["nome", "valor"],
    });

    expect(redigido).toEqual({
      authorization: "[REDACTED]",
      api_key: "[REDACTED]",
      hash_segredo: "[REDACTED]",
      nested: {
        telefone: "[REDACTED]",
        prompt: "[REDACTED]",
        campo: "Authorization: [REDACTED]; CPF [REDACTED]",
      },
      campos_alterados: ["nome", "valor"],
    });
    expect(JSON.stringify(redigido)).not.toContain("99999");
    expect(JSON.stringify(redigido)).not.toContain("123.456");
  });

  it("registra inicio e fim na mesma transacao da mutacao", async () => {
    const tx = {
      auditoriaMcp: {
        create: vi.fn<any>().mockResolvedValue({ id: "audit-1" }),
        update: vi.fn<any>().mockResolvedValue({ id: "audit-1" }),
      },
      lead: { update: vi.fn<any>().mockResolvedValue({ id: "lead-1" }) },
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (callback) => callback(tx as never));
    const inicio = new Date("2026-01-01T00:00:00.000Z");
    const fim = new Date("2026-01-01T00:00:00.125Z");

    const resultado = await executarMutacaoAuditada(
      contexto,
      { ...dados, resumo: { observacoes: "segredo", campos: ["nome"] } },
      async (transaction) => {
        await transaction.lead.update({ where: { id: "lead-1" }, data: { nome: "Novo" } });
        return "resultado";
      },
      { agora: () => [inicio, fim] },
    );

    expect(resultado).toBe("resultado");
    expect(tx.auditoriaMcp.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        id_chave_api: "key-1",
        id_titular: "func-1",
        correlation_id: "corr-1",
        resultado: "INICIADA",
        iniciado_em: inicio,
        resumo_json: JSON.stringify({ observacoes: "[REDACTED]", campos: ["nome"] }),
      }),
    }));
    expect(tx.auditoriaMcp.update).toHaveBeenCalledWith({
      where: { id: "audit-1" },
      data: { resultado: "SUCESSO", finalizado_em: fim, duracao_ms: 125 },
    });
    expect(tx.lead.update).toHaveBeenCalled();
  });

  it("propaga falha da finalizacao para reverter a transacao", async () => {
    const tx = {
      auditoriaMcp: {
        create: vi.fn<any>().mockResolvedValue({ id: "audit-1" }),
        update: vi.fn<any>().mockRejectedValue(new Error("falha auditoria")),
      },
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (callback) => callback(tx as never));

    await expect(executarMutacaoAuditada(contexto, dados, async () => "ok")).rejects.toThrow(
      "falha auditoria",
    );
  });

  it("reverte resultado ok:false e registra NEGADA, nunca SUCESSO", async () => {
    let rollback = false;
    const falha = { ok: false as const, codigo: "CONFLITO", erro: "Domínio rejeitou." };
    const tx = {
      auditoriaMcp: {
        create: vi.fn<any>().mockResolvedValue({ id: "audit-1" }),
        update: vi.fn<any>(),
      },
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (callback) => {
      try {
        return await callback(tx as never);
      } catch (erro) {
        rollback = true;
        throw erro;
      }
    });
    vi.mocked(prisma.auditoriaMcp.create).mockResolvedValue({ id: "audit-final" } as never);

    const resultado = await executarMutacaoAuditada(
      contexto,
      { ...dados, resultado: "SUCESSO" },
      async () => falha,
    );

    expect(resultado).toBe(falha);
    expect(rollback).toBe(true);
    expect(tx.auditoriaMcp.update).not.toHaveBeenCalled();
    expect(prisma.auditoriaMcp.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ resultado: "NEGADA", codigo_erro: "CONFLITO" }),
    });
    expect(prisma.auditoriaMcp.create).not.toHaveBeenCalledWith({
      data: expect.objectContaining({ resultado: "SUCESSO" }),
    });
  });

  it("registra ERRO final depois do rollback sem substituir a exceção", async () => {
    const falha = new Error("falha domínio");
    const tx = {
      auditoriaMcp: {
        create: vi.fn<any>().mockResolvedValue({ id: "audit-1" }),
        update: vi.fn<any>(),
      },
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (callback) => callback(tx as never));
    vi.mocked(prisma.auditoriaMcp.create).mockResolvedValue({ id: "audit-final" } as never);

    await expect(executarMutacaoAuditada(contexto, dados, async () => {
      throw falha;
    })).rejects.toBe(falha);

    expect(prisma.auditoriaMcp.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ resultado: "ERRO", codigo_erro: "ERRO_INTERNO" }),
    });
  });

  it("persiste leitura finalizada sem transacao de dominio", async () => {
    vi.mocked(prisma.auditoriaMcp.create).mockResolvedValue({ id: "audit-1" } as never);
    const inicio = new Date("2026-01-01T00:00:00.000Z");

    await registrarAuditoriaMcp(contexto, {
      ...dados,
      categoria: "read",
      resultado: "NEGADA",
      codigoErro: "SEM_PERMISSAO",
      iniciadoEm: inicio,
      finalizadoEm: new Date(inicio.getTime() + 10),
    });

    expect(prisma.auditoriaMcp.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ resultado: "NEGADA", duracao_ms: 10 }),
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});

describe("retencao", () => {
  it("remove somente expirados em lote maximo de 1000", async () => {
    vi.mocked(prisma.auditoriaMcp.findMany).mockResolvedValue([{ id: "a1" }] as never);
    vi.mocked(prisma.solicitacaoAprovacao.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.idempotenciaMcp.findMany).mockResolvedValue([] as never);
    vi.mocked(prisma.rateLimitMcp.findMany).mockResolvedValue([{ id: "r1" }] as never);
    vi.mocked(prisma.auditoriaMcp.deleteMany).mockResolvedValue({ count: 1 });
    vi.mocked(prisma.rateLimitMcp.deleteMany).mockResolvedValue({ count: 1 });
    const agora = new Date("2026-12-31T00:00:00Z");

    const resultado = await limparRetencaoMcp({ agora });

    expect(resultado).toEqual({ auditoria: 1, aprovacoes: 0, idempotencias: 0, rateLimits: 1 });
    expect(prisma.auditoriaMcp.findMany).toHaveBeenCalledWith({
      where: { criado_em: { lt: new Date("2025-12-31T00:00:00Z") } },
      select: { id: true },
      orderBy: { criado_em: "asc" },
      take: 1000,
    });
    expect(prisma.auditoriaMcp.deleteMany).toHaveBeenCalledWith({ where: { id: { in: ["a1"] } } });
    expect(prisma.rateLimitMcp.findMany).toHaveBeenCalledWith({
      where: { expira_em: { lt: agora } },
      select: { id: true },
      orderBy: { expira_em: "asc" },
      take: 1000,
    });
  });
});
