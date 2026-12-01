import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: { solicitacaoAprovacao: { create: vi.fn<any>(), findUnique: vi.fn<any>(), findFirst: vi.fn<any>(), updateMany: vi.fn<any>() } },
}));

import { prisma } from "@/lib/prisma";
import {
  canonicalizarJson,
  consumirAprovacaoMcp,
  decidirSolicitacaoAprovacao,
  hashArgumentosMcp,
  solicitarAprovacaoMcp,
} from "@/lib/mcp/aprovacao";
import { executarComIdempotenciaMcp } from "@/lib/mcp/idempotencia";

const contexto = {
  id_usuario: "func-1",
  id_titular: "func-1",
  tipo_titular: "FUNCIONARIO" as const,
  id_empresa: "empresa-1",
  perfil: "EMPRESA" as const,
  id_pdv: null,
  id_chave_api: "key-1",
  id_agente: "agente-1",
  origem: "MCP" as const,
  correlation_id: "corr-1",
  permitir_outbound_whatsapp: false,
};

const entrada = {
  idAgenteVersao: "versao-1",
  tool: "crm_lead_delete",
  versaoTool: 1,
  tipoRecurso: "lead",
  idRecurso: "lead-1",
  chaveIdempotencia: "3f6b69f2-79cf-4f0b-a1f2-e48a6ebf28a5",
  argumentos: { id: "lead-1", motivo: "teste" },
  resumoRedigido: "Excluir lead lead-1",
};

beforeEach(() => vi.clearAllMocks());

describe("aprovacao persistida", () => {
  it("canonicaliza objetos independentemente da ordem e gera SHA-256", () => {
    expect(canonicalizarJson({ b: [2, { d: 4, c: 3 }], a: 1 })).toBe('{"a":1,"b":[2,{"c":3,"d":4}]}');
    expect(hashArgumentosMcp({ b: 2, a: 1 })).toBe(hashArgumentosMcp({ a: 1, b: 2 }));
    expect(hashArgumentosMcp({ a: 1 })).toBe("015abd7f5cc57a2dd94b7590f04ad8084273905ee33ec5cebeae62276a97f862");
  });

  it("cria solicitacao vinculada com TTL de 15 minutos", async () => {
    vi.mocked(prisma.solicitacaoAprovacao.findUnique).mockResolvedValue(null);
    vi.mocked(prisma.solicitacaoAprovacao.create).mockImplementation(async ({ data }) => data as never);
    const agora = new Date("2026-01-01T00:00:00Z");

    await solicitarAprovacaoMcp(contexto, entrada, { agora });

    expect(prisma.solicitacaoAprovacao.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        id_empresa: "empresa-1",
        id_chave_api: "key-1",
        id_titular: "func-1",
        id_agente: "agente-1",
        id_agente_versao: "versao-1",
        tool: "crm_lead_delete",
        versao_tool: 1,
        chave_idempotencia: entrada.chaveIdempotencia,
        hash_argumentos: hashArgumentosMcp(entrada.argumentos),
        status: "PENDENTE",
        expira_em: new Date("2026-01-01T00:15:00Z"),
        consumida_em: null,
      }),
    });
  });

  it("recupera solicitação criada concorrentemente sem duplicar aprovação", async () => {
    const existente = {
      id: "aprovacao-1",
      id_empresa: "empresa-1",
      id_chave_api: "key-1",
      id_titular: "func-1",
      tipo_titular: "FUNCIONARIO",
      id_agente: "agente-1",
      id_agente_versao: "versao-1",
      tool: "crm_lead_delete",
      versao_tool: 1,
      tipo_recurso: "lead",
      id_recurso: "lead-1",
      chave_idempotencia: entrada.chaveIdempotencia,
      hash_argumentos: hashArgumentosMcp(entrada.argumentos),
      status: "PENDENTE",
      expira_em: new Date("2026-01-01T00:15:00Z"),
    };
    vi.mocked(prisma.solicitacaoAprovacao.findUnique)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(existente as never);
    vi.mocked(prisma.solicitacaoAprovacao.create).mockRejectedValue({ code: "P2002" });

    const resultado = await solicitarAprovacaoMcp(contexto, entrada, {
      agora: new Date("2026-01-01T00:00:00Z"),
    });

    expect(resultado).toBe(existente);
  });

  it("permite ao proprio titular aprovar uma solicitacao pendente", async () => {
    vi.mocked(prisma.solicitacaoAprovacao.findFirst).mockResolvedValue({
      id: "aprovacao-1",
      status: "PENDENTE",
      expira_em: new Date("2026-01-01T00:15:00Z"),
    } as never);
    vi.mocked(prisma.solicitacaoAprovacao.updateMany).mockResolvedValue({ count: 1 });

    await decidirSolicitacaoAprovacao(contexto, "aprovacao-1", "APROVAR", {
      agora: new Date("2026-01-01T00:05:00Z"),
    });

    expect(prisma.solicitacaoAprovacao.findFirst).toHaveBeenCalledWith({
      where: {
        id: "aprovacao-1",
        id_empresa: "empresa-1",
        id_titular: "func-1",
        tipo_titular: "FUNCIONARIO",
      },
    });
    expect(prisma.solicitacaoAprovacao.updateMany).toHaveBeenCalledWith({
      where: { id: "aprovacao-1", status: "PENDENTE" },
      data: {
        status: "APROVADA",
        decidida_em: new Date("2026-01-01T00:05:00Z"),
        decidida_por_id: "func-1",
        decidida_por_tipo: "FUNCIONARIO",
      },
    });
  });

  it("rejeita argumentos adulterados e consumo concorrente", async () => {
    const tx = {
      solicitacaoAprovacao: {
        findFirst: vi.fn<any>().mockResolvedValue({
          id: "aprovacao-1",
          status: "APROVADA",
          expira_em: new Date("2026-01-01T00:15:00Z"),
          consumida_em: null,
        }),
        updateMany: vi.fn<any>().mockResolvedValue({ count: 0 }),
      },
    };

    await expect(
      consumirAprovacaoMcp(tx as never, contexto, {
        ...entrada,
        aprovacaoId: "aprovacao-1",
        agora: new Date("2026-01-01T00:05:00Z"),
      }),
    ).rejects.toMatchObject({ status: 409, codigo: "APROVACAO_INVALIDA" });
    expect(tx.solicitacaoAprovacao.updateMany).toHaveBeenCalledWith({
      where: {
        id: "aprovacao-1",
        status: "APROVADA",
        consumida_em: null,
        expira_em: { gt: new Date("2026-01-01T00:05:00Z") },
      },
      data: { status: "CONSUMIDA", consumida_em: new Date("2026-01-01T00:05:00Z") },
    });
  });
});

describe("idempotencia transacional", () => {
  it("retorna resultado concluido sem repetir a mutacao", async () => {
    const tx = {
      idempotenciaMcp: {
        findUnique: vi.fn<any>().mockResolvedValue({
          id: "idem-1",
          hash_operacao: hashArgumentosMcp({ tool: "crm_lead_delete", argumentos: { id: "lead-1" } }),
          status: "CONCLUIDA",
          resultado_json: JSON.stringify({ removido: true }),
          expira_em: new Date("2099-01-01T00:00:00Z"),
        }),
        create: vi.fn<any>(),
        update: vi.fn<any>(),
      },
    };
    const mutacao = vi.fn<any>();

    const resultado = await executarComIdempotenciaMcp(tx as never, contexto, {
      chave: entrada.chaveIdempotencia,
      operacao: { tool: "crm_lead_delete", argumentos: { id: "lead-1" } },
    }, mutacao);

    expect(resultado).toEqual({ resultado: { removido: true }, idempotente: true });
    expect(mutacao).not.toHaveBeenCalled();
  });

  it("recupera replay concorrente após conflito único sem duplicar efeitos", async () => {
    const tx = {
      idempotenciaMcp: {
        findUnique: vi.fn<any>()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({
            id: "idem-1",
            hash_operacao: hashArgumentosMcp({ tool: "crm_lead_delete", argumentos: { id: "lead-1" } }),
            status: "CONCLUIDA",
            resultado_json: JSON.stringify({ removido: true }),
            expira_em: new Date("2099-01-01T00:00:00Z"),
          }),
        create: vi.fn<any>().mockRejectedValue({ code: "P2002" }),
        update: vi.fn<any>(),
      },
    };
    const mutacao = vi.fn<any>();

    const resultado = await executarComIdempotenciaMcp(tx as never, contexto, {
      chave: entrada.chaveIdempotencia,
      operacao: { tool: "crm_lead_delete", argumentos: { id: "lead-1" } },
    }, mutacao);

    expect(resultado).toEqual({ resultado: { removido: true }, idempotente: true });
    expect(mutacao).not.toHaveBeenCalled();
  });

  it("não conclui nem cacheia um resultado de domínio com erro", async () => {
    const tx = {
      idempotenciaMcp: {
        findUnique: vi.fn<any>().mockResolvedValue(null),
        create: vi.fn<any>().mockResolvedValue({ id: "idem-1" }),
        update: vi.fn<any>(),
      },
    };
    const falha = { ok: false as const, codigo: "CONFLITO", erro: "Não executado." };

    const resultado = await executarComIdempotenciaMcp(tx as never, contexto, {
      chave: entrada.chaveIdempotencia,
      operacao: { tool: "crm_lead_delete", argumentos: { id: "lead-1" } },
    }, async () => falha);

    expect(resultado).toEqual({ resultado: falha, idempotente: false });
    expect(tx.idempotenciaMcp.update).not.toHaveBeenCalled();
  });

  it("não repete resultado cuja validade de 24h expirou", async () => {
    const agora = new Date("2026-01-02T00:00:00Z");
    const tx = {
      idempotenciaMcp: {
        findUnique: vi.fn<any>()
          .mockResolvedValueOnce({
            id: "idem-antigo",
            hash_operacao: hashArgumentosMcp({ tool: "crm_lead_delete", argumentos: { id: "lead-1" } }),
            status: "CONCLUIDA",
            resultado_json: JSON.stringify({ removido: "antigo" }),
            expira_em: new Date("2026-01-01T23:59:59Z"),
          })
          .mockResolvedValueOnce(null),
        deleteMany: vi.fn<any>().mockResolvedValue({ count: 1 }),
        create: vi.fn<any>().mockResolvedValue({ id: "idem-novo" }),
        update: vi.fn<any>().mockResolvedValue({ id: "idem-novo" }),
      },
    };

    const resultado = await executarComIdempotenciaMcp(tx as never, contexto, {
      chave: entrada.chaveIdempotencia,
      operacao: { tool: "crm_lead_delete", argumentos: { id: "lead-1" } },
      agora,
    }, async () => ({ removido: "novo" }));

    expect(resultado).toEqual({ resultado: { removido: "novo" }, idempotente: false });
    expect(tx.idempotenciaMcp.deleteMany).toHaveBeenCalledWith({
      where: { id: "idem-antigo", expira_em: { lte: agora } },
    });
    expect(tx.idempotenciaMcp.create).toHaveBeenCalledOnce();
  });

  it("cria, executa e conclui na transacao recebida", async () => {
    const tx = {
      idempotenciaMcp: {
        findUnique: vi.fn<any>().mockResolvedValue(null),
        create: vi.fn<any>().mockResolvedValue({ id: "idem-1" }),
        update: vi.fn<any>().mockResolvedValue({ id: "idem-1", status: "CONCLUIDA" }),
      },
    };

    const resultado = await executarComIdempotenciaMcp(tx as never, contexto, {
      chave: entrada.chaveIdempotencia,
      operacao: { tool: "crm_lead_delete", argumentos: { id: "lead-1" } },
      agora: new Date("2026-01-01T00:00:00Z"),
    }, async () => ({ removido: true }));

    expect(resultado).toEqual({ resultado: { removido: true }, idempotente: false });
    expect(tx.idempotenciaMcp.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: "PROCESSANDO", expira_em: new Date("2026-01-02T00:00:00Z") }),
    }));
    expect(tx.idempotenciaMcp.update).toHaveBeenCalledWith({
      where: { id: "idem-1" },
      data: expect.objectContaining({
        status: "CONCLUIDA",
        resultado_json: JSON.stringify({ removido: true }),
        concluida_em: new Date("2026-01-01T00:00:00Z"),
      }),
    });
  });
});
