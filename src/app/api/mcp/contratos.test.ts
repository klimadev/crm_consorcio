import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/permissoes", () => ({ exigirSessao: vi.fn<any>() }));
vi.mock("@/lib/mcp/chaves-api", () => ({
  ErroChaveApi: class ErroChaveApi extends Error {
    constructor(public status: number, public codigo: string, message: string) {
      super(message);
    }
  },
  criarChaveApi: vi.fn<any>(),
  listarChavesApi: vi.fn<any>(),
  revogarChaveApi: vi.fn<any>(),
  renomearChaveApi: vi.fn<any>(),
  rotacionarChaveApi: vi.fn<any>(),
}));
vi.mock("@/lib/mcp/identidade", () => ({ contextoWebAtual: vi.fn<any>() }));
vi.mock("@/lib/mcp/historico", () => ({ listarHistoricoMcp: vi.fn<any>() }));
vi.mock("@/lib/mcp/aprovacao", () => ({ decidirSolicitacaoAprovacao: vi.fn<any>() }));
vi.mock("@/lib/mcp/auditoria", () => ({ limparRetencaoMcp: vi.fn<any>() }));

import { NextResponse } from "next/server";
import { exigirSessao } from "@/lib/permissoes";
import { criarChaveApi, ErroChaveApi, listarChavesApi, rotacionarChaveApi } from "@/lib/mcp/chaves-api";
import { contextoWebAtual } from "@/lib/mcp/identidade";
import { listarHistoricoMcp } from "@/lib/mcp/historico";
import { decidirSolicitacaoAprovacao } from "@/lib/mcp/aprovacao";
import { limparRetencaoMcp } from "@/lib/mcp/auditoria";
import { GET as listarChaves, POST as criarChave } from "@/app/api/chaves-api/route";
import { POST as rotacionar } from "@/app/api/chaves-api/[id]/rotacionar/route";
import { GET as historico } from "@/app/api/auditoria-mcp/route";
import { POST as decidir } from "@/app/api/mcp/aprovacoes/[id]/route";
import { POST as limparRetencao } from "@/app/api/internal/mcp/retencao/route";

const sessao = {
  id_usuario: "func-1",
  id_empresa: "empresa-1",
  perfil: "EMPRESA" as const,
  id_pdv: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(exigirSessao).mockResolvedValue({ sessao, erro: null });
});

describe("contratos HTTP de persistência MCP", () => {
  it("retorna 401 padronizado sem sessão e não cria key", async () => {
    vi.mocked(exigirSessao).mockResolvedValue({
      sessao: null,
      erro: NextResponse.json({ erro: "Não autenticado.", codigo: "NAO_AUTENTICADO" }, { status: 401 }),
    });
    const response = await criarChave(new Request("http://localhost/api/chaves-api", {
      method: "POST",
      body: JSON.stringify({ nome: "Pessoal" }),
    }) as never);

    expect(response.status).toBe(401);
    expect(criarChaveApi).not.toHaveBeenCalled();
  });

  it("cria com 201 e expõe segredo somente no corpo inicial", async () => {
    vi.mocked(criarChaveApi).mockResolvedValue({
      segredo: "mcp_abcdef123456_segredo",
      chave: { id: "key-1", nome: "Pessoal", prefixo: "abcdef123456" },
    } as never);
    const response = await criarChave(new Request("http://localhost/api/chaves-api", {
      method: "POST",
      body: JSON.stringify({ nome: "Pessoal" }),
    }) as never);
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body).toEqual({
      chave: { id: "key-1", nome: "Pessoal", prefixo: "abcdef123456" },
      segredo: "mcp_abcdef123456_segredo",
    });
    expect(body.chave).not.toHaveProperty("hash_segredo");
    expect(vi.mocked(criarChaveApi).mock.calls[0][1]).toEqual({ nome: "Pessoal" });
  });

  it("padroniza 403 ao tentar administrar criação de terceiro", async () => {
    vi.mocked(criarChaveApi).mockRejectedValue(
      new ErroChaveApi(403, "SEM_PERMISSAO", "Sem permissão."),
    );
    const response = await criarChave(new Request("http://localhost/api/chaves-api", {
      method: "POST",
      body: JSON.stringify({ nome: "Outro", id_titular: "func-2", tipo_titular: "FUNCIONARIO" }),
    }) as never);

    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ erro: "Sem permissão.", codigo: "SEM_PERMISSAO" });
  });

  it("rotaciona pela rota dedicada", async () => {
    vi.mocked(rotacionarChaveApi).mockResolvedValue({
      segredo: "mcp_abcdef123456_novo",
      chave: { id: "key-nova" },
    } as never);

    const response = await rotacionar(new Request("http://localhost/api/chaves-api/key-1/rotacionar", {
      method: "POST",
    }) as never, { params: Promise.resolve({ id: "key-1" }) });

    expect(response.status).toBe(201);
    expect(rotacionarChaveApi).toHaveBeenCalledWith(sessao, "key-1");
  });

  it("consulta histórico com filtros validados e escopo atual", async () => {
    vi.mocked(contextoWebAtual).mockResolvedValue({
      id_usuario: "func-1",
      id_titular: "func-1",
      tipo_titular: "FUNCIONARIO",
      id_empresa: "empresa-1",
      perfil: "EMPRESA",
      id_pdv: null,
      id_chave_api: null,
      id_agente: null,
      origem: "WEB",
      correlation_id: "corr-1",
      permitir_outbound_whatsapp: true,
    });
    vi.mocked(listarHistoricoMcp).mockResolvedValue({ eventos: [], paginacao: {} } as never);

    const response = await historico(new Request(
      "http://localhost/api/auditoria-mcp?escopo=empresa&tool=crm_leads_list&pagina=1&limite=20",
    ) as never);

    expect(response.status).toBe(200);
    expect(listarHistoricoMcp).toHaveBeenCalledWith(
      expect.objectContaining({ id_titular: "func-1" }),
      expect.objectContaining({ escopo: "empresa", tool: "crm_leads_list", pagina: 1, porPagina: 20 }),
    );
  });

  it("persiste aprovação pontual do próprio titular", async () => {
    vi.mocked(contextoWebAtual).mockResolvedValue({ id_titular: "func-1" } as never);
    vi.mocked(decidirSolicitacaoAprovacao).mockResolvedValue({ id: "aprovacao-1", status: "APROVADA" });

    const response = await decidir(new Request("http://localhost/api/mcp/aprovacoes/aprovacao-1", {
      method: "POST",
      body: JSON.stringify({ acao: "APROVAR" }),
    }) as never, { params: Promise.resolve({ id: "aprovacao-1" }) });

    expect(response.status).toBe(200);
    expect(decidirSolicitacaoAprovacao).toHaveBeenCalledWith(
      expect.objectContaining({ id_titular: "func-1" }),
      "aprovacao-1",
      "APROVAR",
    );
  });

  it("protege a limpeza diária e executa um lote por modelo", async () => {
    process.env.INTERNAL_AUTOMATION_TOKEN = "token-interno-teste";
    vi.mocked(limparRetencaoMcp).mockResolvedValue({ auditoria: 1000, aprovacoes: 0, idempotencias: 0, rateLimits: 50 });

    const negada = await limparRetencao(new Request("http://localhost/api/internal/mcp/retencao", { method: "POST" }) as never);
    expect(negada.status).toBe(401);
    expect(limparRetencaoMcp).not.toHaveBeenCalled();

    const response = await limparRetencao(new Request("http://localhost/api/internal/mcp/retencao", {
      method: "POST",
      headers: { "x-internal-token": "token-interno-teste" },
    }) as never);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, auditoria: 1000, aprovacoes: 0, idempotencias: 0, rateLimits: 50 });
  });

  it("lista somente metadados por padrão", async () => {
    vi.mocked(listarChavesApi).mockResolvedValue([{ id: "key-1", prefixo: "abc" }] as never);

    const response = await listarChaves(new Request("http://localhost/api/chaves-api") as never);

    expect(response.status).toBe(200);
    expect(listarChavesApi).toHaveBeenCalledWith(sessao, { escopo: undefined, id_titular: undefined });
  });
});
