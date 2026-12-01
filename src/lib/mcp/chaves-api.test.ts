import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    chaveApi: {
      findUnique: vi.fn<any>(),
      findFirst: vi.fn<any>(),
      findMany: vi.fn<any>(),
      create: vi.fn<any>(),
      update: vi.fn<any>(),
      updateMany: vi.fn<any>(),
    },
    funcionario: { findFirst: vi.fn<any>() },
    empresa: { findFirst: vi.fn<any>() },
    agente: { findFirst: vi.fn<any>() },
    $transaction: vi.fn<any>(),
  },
}));

import { prisma } from "@/lib/prisma";
import {
  calcularHashChaveApi,
  criarChaveApi,
  criarMaterialChaveApi,
  resolverChaveApi,
  rotacionarChaveApi,
} from "@/lib/mcp/chaves-api";

const pepper = "pepper-de-teste-com-entropia-suficiente-123456";
const sessaoAdmin = {
  id_usuario: "func-admin",
  id_empresa: "empresa-1",
  perfil: "EMPRESA" as const,
  id_pdv: "pdv-antigo",
};

beforeEach(() => {
  vi.clearAllMocks();
  process.env.API_KEY_PEPPER = pepper;
  process.env.NODE_ENV = "test";
});

describe("segredo de API key", () => {
  it("gera 256 bits de segredo e persiste somente HMAC com pepper", () => {
    const material = criarMaterialChaveApi({ pepper });

    expect(material.segredo).toMatch(/^mcp_[a-f0-9]{12}_[A-Za-z0-9_-]{43}$/);
    expect(material.prefixo).toHaveLength(12);
    expect(material.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(material.hash).toBe(calcularHashChaveApi(material.segredo, pepper));
    expect(material.hash).not.toBe(calcularHashChaveApi(material.segredo, `${pepper}-outro`));
    expect(JSON.stringify(material)).not.toContain("hash_segredo");
  });

  it("falha explicitamente sem pepper seguro em producao", () => {
    process.env.NODE_ENV = "production";
    delete process.env.API_KEY_PEPPER;

    expect(() => criarMaterialChaveApi()).toThrow("API_KEY_PEPPER");
  });
});

describe("resolucao e revalidacao do titular", () => {
  it("deriva EMPRESA para ADMINISTRADOR e usa o PDV atual", async () => {
    const segredo = criarMaterialChaveApi({ pepper }).segredo;
    vi.mocked(prisma.chaveApi.findUnique).mockResolvedValue({
      id: "key-1",
      id_empresa: "empresa-1",
      id_titular: "func-admin",
      tipo_titular: "FUNCIONARIO",
      agente_padrao_id: "agente-1",
      estado: "ATIVA",
      expira_em: null,
    } as never);
    vi.mocked(prisma.funcionario.findFirst).mockResolvedValue({
      id: "func-admin",
      id_empresa: "empresa-1",
      ativo: true,
      cargo: "ADMINISTRADOR",
      id_pdv: "pdv-novo",
    } as never);

    const resultado = await resolverChaveApi(segredo, { correlationId: "corr-1" });

    expect(resultado.ok).toBe(true);
    if (!resultado.ok) return;
    expect(resultado.contexto).toMatchObject({
      id_usuario: "func-admin",
      id_titular: "func-admin",
      tipo_titular: "FUNCIONARIO",
      id_empresa: "empresa-1",
      perfil: "EMPRESA",
      id_pdv: "pdv-novo",
      id_chave_api: "key-1",
      id_agente: "agente-1",
      origem: "MCP",
      correlation_id: "corr-1",
      permitir_outbound_whatsapp: false,
    });
    expect(prisma.chaveApi.update).toHaveBeenCalledWith({
      where: { id: "key-1" },
      data: { ultimo_uso_em: expect.any(Date) },
    });
  });

  it("rejeita funcionario inativo com 401 sem vazar o titular", async () => {
    const segredo = criarMaterialChaveApi({ pepper }).segredo;
    vi.mocked(prisma.chaveApi.findUnique).mockResolvedValue({
      id: "key-1",
      id_empresa: "empresa-1",
      id_titular: "func-1",
      tipo_titular: "FUNCIONARIO",
      agente_padrao_id: null,
      estado: "ATIVA",
      expira_em: null,
    } as never);
    vi.mocked(prisma.funcionario.findFirst).mockResolvedValue(null);

    const resultado = await resolverChaveApi(segredo);

    expect(resultado).toMatchObject({ ok: false, status: 401, codigo: "NAO_AUTENTICADO" });
    expect(prisma.chaveApi.update).not.toHaveBeenCalled();
  });

  it.each([
    { estado: "REVOGADA", expira_em: null },
    { estado: "ATIVA", expira_em: new Date("2025-01-01T00:00:00Z") },
  ])("rejeita key revogada ou expirada com 401", async (chave) => {
    const segredo = criarMaterialChaveApi({ pepper }).segredo;
    vi.mocked(prisma.chaveApi.findUnique).mockResolvedValue({
      id: "key-1",
      id_empresa: "empresa-1",
      id_titular: "func-1",
      tipo_titular: "FUNCIONARIO",
      agente_padrao_id: null,
      ...chave,
    } as never);

    const resultado = await resolverChaveApi(segredo, { agora: new Date("2026-01-01T00:00:00Z") });

    expect(resultado).toMatchObject({ ok: false, status: 401, codigo: "NAO_AUTENTICADO" });
    expect(prisma.funcionario.findFirst).not.toHaveBeenCalled();
  });

  it("falha fechado com 403 para GERENTE sem PDV", async () => {
    const segredo = criarMaterialChaveApi({ pepper }).segredo;
    vi.mocked(prisma.chaveApi.findUnique).mockResolvedValue({
      id: "key-1",
      id_empresa: "empresa-1",
      id_titular: "gerente-1",
      tipo_titular: "FUNCIONARIO",
      agente_padrao_id: null,
      estado: "ATIVA",
      expira_em: null,
    } as never);
    vi.mocked(prisma.funcionario.findFirst).mockResolvedValue({
      id: "gerente-1",
      id_empresa: "empresa-1",
      ativo: true,
      cargo: "GERENTE",
      id_pdv: null,
    } as never);

    const resultado = await resolverChaveApi(segredo);

    expect(resultado).toMatchObject({ ok: false, status: 403, codigo: "SEM_PERMISSAO" });
  });
});

describe("gestao propria e rotacao", () => {
  it("nao deixa EMPRESA rotacionar key de funcionário", async () => {
    vi.mocked(prisma.funcionario.findFirst).mockResolvedValue({
      id: "func-admin",
      id_empresa: "empresa-1",
      ativo: true,
      cargo: "ADMINISTRADOR",
      id_pdv: "pdv-1",
    } as never);
    vi.mocked(prisma.chaveApi.findFirst).mockResolvedValue({
      id: "key-outro",
      id_empresa: "empresa-1",
      id_titular: "func-2",
      tipo_titular: "FUNCIONARIO",
      estado: "ATIVA",
    } as never);

    await expect(rotacionarChaveApi(sessaoAdmin, "key-outro")).rejects.toMatchObject({
      status: 403,
      codigo: "SEM_PERMISSAO",
    });
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("cria somente para o titular autenticado e devolve o segredo uma vez", async () => {
    vi.mocked(prisma.funcionario.findFirst).mockResolvedValue({
      id: "func-admin",
      id_empresa: "empresa-1",
      ativo: true,
      cargo: "ADMINISTRADOR",
      id_pdv: "pdv-1",
    } as never);
    vi.mocked(prisma.chaveApi.create).mockImplementation(async ({ data }) => ({
      ...data,
      id: "key-nova",
      criado_em: new Date("2026-01-01T00:00:00Z"),
      atualizado_em: new Date("2026-01-01T00:00:00Z"),
      ultimo_uso_em: null,
      revogada_em: null,
    }) as never);

    const resultado = await criarChaveApi(sessaoAdmin, { nome: "Claude pessoal" });

    expect(resultado.chave.id).toBe("key-nova");
    expect(resultado.chave.id_titular).toBe("func-admin");
    expect(resultado.chave.tipo_titular).toBe("FUNCIONARIO");
    expect(resultado.segredo).toMatch(/^mcp_/);
    expect(resultado.chave).not.toHaveProperty("hash_segredo");
    expect(resultado.chave).not.toHaveProperty("segredo");
    expect(prisma.chaveApi.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        id_titular: "func-admin",
        tipo_titular: "FUNCIONARIO",
        id_empresa: "empresa-1",
        nome: "Claude pessoal",
        estado: "ATIVA",
        hash_segredo: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
    });
  });

  it("rotaciona em transacao, revoga a antiga e retorna outro identificador", async () => {
    vi.mocked(prisma.funcionario.findFirst).mockResolvedValue({
      id: "func-admin",
      id_empresa: "empresa-1",
      ativo: true,
      cargo: "ADMINISTRADOR",
      id_pdv: "pdv-1",
    } as never);
    vi.mocked(prisma.chaveApi.findFirst).mockResolvedValue({
      id: "key-antiga",
      id_empresa: "empresa-1",
      id_titular: "func-admin",
      tipo_titular: "FUNCIONARIO",
      agente_padrao_id: null,
      nome: "Pessoal",
      estado: "ATIVA",
      expira_em: null,
    } as never);
    const tx = {
      chaveApi: {
        updateMany: vi.fn<any>().mockResolvedValue({ count: 1 }),
        create: vi.fn<any>().mockImplementation(async ({ data }) => ({
          ...data,
          id: "key-nova",
          criado_em: new Date("2026-01-01T00:00:00Z"),
          atualizado_em: new Date("2026-01-01T00:00:00Z"),
          ultimo_uso_em: null,
          revogada_em: null,
        })),
      },
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (callback) => callback(tx as never));

    const resultado = await rotacionarChaveApi(sessaoAdmin, "key-antiga");

    expect(resultado.chave.id).toBe("key-nova");
    expect(resultado.chave.id).not.toBe("key-antiga");
    expect(tx.chaveApi.updateMany).toHaveBeenCalledWith({
      where: { id: "key-antiga", estado: "ATIVA" },
      data: { estado: "REVOGADA", revogada_em: expect.any(Date) },
    });
    expect(tx.chaveApi.create).toHaveBeenCalled();
  });
});
