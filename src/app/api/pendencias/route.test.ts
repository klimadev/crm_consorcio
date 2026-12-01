import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api/route-guards", () => ({
  withSessao: vi.fn<(...args: never[]) => unknown>(
    (
      _request: NextRequest,
      callback: (contexto: {
        sessao: {
          id_usuario: string;
          id_empresa: string;
          perfil: "GERENTE";
          id_pdv: null;
        };
      }) => unknown,
    ) => callback({
      sessao: {
        id_usuario: "gerente-1",
        id_empresa: "empresa-1",
        perfil: "GERENTE",
        id_pdv: null,
      },
    }),
  ),
  withPerfis: vi.fn<(...args: never[]) => unknown>(),
}));

vi.mock("@/lib/pendencias-dinamicas", () => ({
  detectarPendenciasDinamicas: vi.fn<(...args: never[]) => unknown>(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    lead: { findMany: vi.fn<(...args: never[]) => unknown>() },
    funcionario: { findMany: vi.fn<(...args: never[]) => unknown>() },
    transferenciaLead: { findMany: vi.fn<(...args: never[]) => unknown>() },
  },
}));

import { GET } from "@/app/api/pendencias/route";
import { detectarPendenciasDinamicas } from "@/lib/pendencias-dinamicas";
import { prisma } from "@/lib/prisma";

describe("GET /api/pendencias", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(detectarPendenciasDinamicas).mockResolvedValue([]);
    vi.mocked(prisma.lead.findMany).mockResolvedValue([]);
  });

  it("nao amplia pendencias para a empresa quando GERENTE nao possui PDV", async () => {
    expect.hasAssertions();

    const resposta = await GET(new NextRequest("http://localhost/api/pendencias"));

    expect(resposta.status).toBe(200);
    expect(detectarPendenciasDinamicas).toHaveBeenCalledWith(
      "empresa-1",
      undefined,
      {
        id_empresa: "empresa-1",
        id_funcionario: { in: [] },
      },
    );
    expect(prisma.funcionario.findMany).not.toHaveBeenCalled();
  });
});
