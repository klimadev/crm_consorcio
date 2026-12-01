import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoOperacao } from "@/lib/dominio";

vi.mock("@/modules/agentes/server", () => ({
  criarAgente: vi.fn<(...args: never[]) => unknown>(),
  listarAgentes: vi.fn<(...args: never[]) => unknown>(),
  obterAgente: vi.fn<(...args: never[]) => unknown>(),
  atualizarAgente: vi.fn<(...args: never[]) => unknown>(),
  excluirAgente: vi.fn<(...args: never[]) => unknown>(),
  publicarAgente: vi.fn<(...args: never[]) => unknown>(),
  testarAgenteRegistrado: vi.fn<(...args: never[]) => unknown>(),
}));
vi.mock("@/lib/permissoes", () => ({ exigirSessao: vi.fn<(...args: never[]) => unknown>() }));
vi.mock("@/lib/mcp/identidade", () => ({ contextoWebAtual: vi.fn<(...args: never[]) => unknown>() }));

import { contextoWebAtual } from "@/lib/mcp/identidade";
import { exigirSessao } from "@/lib/permissoes";
import {
  criarAgente,
  listarAgentes,
  publicarAgente,
  testarAgenteRegistrado,
} from "@/modules/agentes/server";
import { GET, POST } from "@/app/api/agentes/route";
import { POST as publicar } from "@/app/api/agentes/[id]/publicar/route";
import { POST as testar } from "@/app/api/agentes/[id]/teste/route";

const contexto: ContextoOperacao = {
  id_usuario: "user-1",
  id_titular: "user-1",
  tipo_titular: "FUNCIONARIO",
  id_empresa: "empresa-1",
  perfil: "EMPRESA",
  id_pdv: null,
  id_chave_api: null,
  id_agente: null,
  origem: "WEB",
  correlation_id: "corr-http",
  permitir_outbound_whatsapp: true,
};

describe("contratos HTTP de agentes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(exigirSessao).mockResolvedValue({
      sessao: {
        id_usuario: "user-1",
        id_empresa: "empresa-1",
        perfil: "EMPRESA",
        id_pdv: null,
      },
      erro: null,
    });
    vi.mocked(contextoWebAtual).mockResolvedValue(contexto);
  });

  it("cria rascunho com status 201 e retorna lista no contrato da UI", async () => {
    vi.mocked(criarAgente).mockResolvedValue({
      ok: true,
      dados: { agente: { id: "agente-1", estado: "RASCUNHO" } as never },
    });
    const resposta = await POST(new NextRequest("http://localhost/api/agentes", {
      method: "POST",
      body: JSON.stringify({ nome: "Agente" }),
    }));
    expect(resposta.status).toBe(201);
    expect(await resposta.json()).toEqual({ agente: { id: "agente-1", estado: "RASCUNHO" } });
  });

  it("publica pela rota dedicada sem exigir corpo", async () => {
    vi.mocked(publicarAgente).mockResolvedValue({
      ok: true,
      dados: { agente: { id: "agente-1" } as never, versao: 2 },
    });
    const resposta = await publicar(new NextRequest("http://localhost/api/agentes/agente-1/publicar", {
      method: "POST",
      body: "{}",
    }), { params: Promise.resolve({ id: "agente-1" }) });
    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual({ agente: { id: "agente-1" }, versao: 2 });
  });

  it("informa indisponibilidade real quando a porta do registry não foi integrada", async () => {
    vi.mocked(testarAgenteRegistrado).mockResolvedValue(null);
    const resposta = await testar(new NextRequest("http://localhost/api/agentes/agente-1/teste", {
      method: "POST",
      body: JSON.stringify({ tool: "crm_leads_list", argumentos: {}, dry_run: true }),
    }), { params: Promise.resolve({ id: "agente-1" }) });
    expect(resposta.status).toBe(503);
    expect(await resposta.json()).toMatchObject({
      codigo: "REGISTRO_MCP_INDISPONIVEL",
      correlation_id: "corr-http",
    });
  });

  it("preserva código e correlation ID nos erros do domínio", async () => {
    vi.mocked(criarAgente).mockResolvedValue({
      ok: false,
      codigo: "VALIDACAO",
      erro: "Tool inválida.",
    });
    const resposta = await POST(new NextRequest("http://localhost/api/agentes", {
      method: "POST",
      body: "{}",
    }));
    expect(resposta.status).toBe(400);
    expect(await resposta.json()).toEqual({
      erro: "Tool inválida.",
      codigo: "VALIDACAO",
      correlation_id: "corr-http",
    });
  });

  it("expõe GET /api/agentes", async () => {
    vi.mocked(listarAgentes).mockResolvedValue({ ok: true, dados: { agentes: [] } });
    const resposta = await GET(new NextRequest("http://localhost/api/agentes"));
    expect(resposta.status).toBe(200);
    expect(await resposta.json()).toEqual({ agentes: [] });
  });
});
