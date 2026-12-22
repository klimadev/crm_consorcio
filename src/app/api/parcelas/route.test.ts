import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/permissoes", () => ({
  exigirSessao: vi.fn<() => Promise<unknown>>(),
  respostaSemPermissao: vi.fn<() => Response>(() => new Response(JSON.stringify({ erro: "Sem permissão." }), { status: 403 })),
  podeModificarPlanoParcelas: (sessao: { perfil: string }) => sessao.perfil !== "ADMINISTRADOR_FINANCEIRO",
  whereLeadsPorPerfil: vi.fn<() => Promise<unknown>>(),
}));

vi.mock("@/modules/financeiro/server", () => ({
  gerarPlanoParcelas: vi.fn<() => Promise<unknown>>(),
  listarParcelas: vi.fn<() => Promise<unknown>>(),
  excluirPlanoParcelas: vi.fn<() => Promise<unknown>>(),
}));

import { GET, POST } from "@/app/api/parcelas/route";
import { exigirSessao } from "@/lib/permissoes";
import { gerarPlanoParcelas, listarParcelas } from "@/modules/financeiro/server";

const sessaoFinanceiro = {
  erro: null,
  sessao: { id_usuario: "fin-1", id_empresa: "emp-1", perfil: "ADMINISTRADOR_FINANCEIRO", id_pdv: null },
};

describe("GET/POST /api/parcelas", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(exigirSessao).mockResolvedValue(sessaoFinanceiro as never);
    vi.mocked(listarParcelas).mockResolvedValue({
      ok: true,
      dados: { parcelas: [], total: 0, tem_mais: false },
    } as never);
  });

  it("ADMINISTRADOR_FINANCEIRO pode listar parcelas (GET)", async () => {
    const resposta = await GET(new Request("http://localhost/api/parcelas") as never);

    expect(resposta.status).toBe(200);
    expect(vi.mocked(listarParcelas)).toHaveBeenCalled();
  });

  it("ADMINISTRADOR_FINANCEIRO nao pode gerar plano (POST 403)", async () => {
    const resposta = await POST(
      new Request("http://localhost/api/parcelas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }) as never,
    );

    expect(resposta.status).toBe(403);
    expect(vi.mocked(gerarPlanoParcelas)).not.toHaveBeenCalled();
  });
});
