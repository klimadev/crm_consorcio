import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({
  prisma: { rateLimitMcp: {}, $transaction: vi.fn<any>() },
}));

import { prisma } from "@/lib/prisma";
import { consumirRateLimitMcp } from "@/lib/mcp/rate-limit";

beforeEach(() => vi.clearAllMocks());

function transacaoCom(rateLimit: unknown) {
  vi.mocked(prisma.$transaction).mockImplementation(async (callback) =>
    callback({ rateLimitMcp: rateLimit } as never),
  );
}

describe("rate limit persistido", () => {
  it("incrementa atomicamente e mantem janelas de leitura e escrita separadas", async () => {
    const rateLimit = {
      findUnique: vi.fn<any>().mockResolvedValue({
        id: "rate-1",
        quantidade: 119,
        janela_inicio: new Date("2026-01-01T00:00:00Z"),
        expira_em: new Date("2026-01-01T00:01:00Z"),
      }),
      updateMany: vi.fn<any>().mockResolvedValue({ count: 1 }),
      create: vi.fn<any>(),
    };
    transacaoCom(rateLimit);
    const agora = new Date("2026-01-01T00:00:30.000Z");

    const resultado = await consumirRateLimitMcp({
      idChaveApi: "key-1",
      categoria: "read",
      agora,
    });

    expect(resultado).toMatchObject({ permitido: true, limite: 120, restante: 0, retryAfterSegundos: 0 });
    expect(rateLimit.findUnique).toHaveBeenCalledWith({
      where: {
        id_chave_api_classe_janela_inicio: {
          id_chave_api: "key-1",
          classe: "read",
          janela_inicio: new Date("2026-01-01T00:00:00Z"),
        },
      },
    });
    expect(rateLimit.updateMany).toHaveBeenCalledWith({
      where: { id: "rate-1", quantidade: { lt: 120 } },
      data: { quantidade: { increment: 1 } },
    });
  });

  it("retorna 429 e Retry-After sem ultrapassar a cota", async () => {
    const rateLimit = {
      findUnique: vi.fn<any>().mockResolvedValue({
        id: "rate-1",
        quantidade: 30,
        janela_inicio: new Date("2026-01-01T00:00:00Z"),
        expira_em: new Date("2026-01-01T00:01:00Z"),
      }),
      updateMany: vi.fn<any>().mockResolvedValue({ count: 0 }),
      create: vi.fn<any>(),
    };
    transacaoCom(rateLimit);

    const resultado = await consumirRateLimitMcp({
      idChaveApi: "key-1",
      categoria: "financial_write",
      agora: new Date("2026-01-01T00:00:15.100Z"),
    });

    expect(resultado).toMatchObject({ permitido: false, limite: 30, retryAfterSegundos: 45 });
    expect(rateLimit.findUnique.mock.calls[0][0]).toMatchObject({
      where: { id_chave_api_classe_janela_inicio: { classe: "write" } },
    });
  });

  it("cria a primeira janela com quantidade um", async () => {
    const rateLimit = {
      findUnique: vi.fn<any>().mockResolvedValue(null),
      create: vi.fn<any>().mockResolvedValue({ id: "rate-nova", quantidade: 1 }),
      updateMany: vi.fn<any>(),
    };
    transacaoCom(rateLimit);

    const resultado = await consumirRateLimitMcp({
      idChaveApi: "key-1",
      categoria: "write",
      agora: new Date("2026-01-01T00:00:59.900Z"),
    });

    expect(resultado.permitido).toBe(true);
    expect(rateLimit.create).toHaveBeenCalledWith({
      data: {
        id_chave_api: "key-1",
        classe: "write",
        janela_inicio: new Date("2026-01-01T00:00:00Z"),
        quantidade: 1,
        expira_em: new Date("2026-01-01T00:01:00Z"),
      },
    });
  });
});
