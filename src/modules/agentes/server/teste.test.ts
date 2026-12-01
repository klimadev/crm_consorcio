import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoOperacao } from "@/lib/dominio";

vi.mock("@/lib/prisma", () => ({
  prisma: { agente: { findFirst: vi.fn<(...args: never[]) => unknown>() } },
}));

import { prisma } from "@/lib/prisma";
import { testarAgente, type PortaTesteAgente } from "./teste";

const contexto: ContextoOperacao = {
  id_usuario: "user-2",
  id_titular: "user-2",
  tipo_titular: "FUNCIONARIO",
  id_empresa: "empresa-1",
  perfil: "COLABORADOR",
  id_pdv: "pdv-1",
  id_chave_api: null,
  id_agente: null,
  origem: "WEB",
  correlation_id: "corr-teste",
  permitir_outbound_whatsapp: true,
};

const agente = {
  id: "agente-1",
  id_empresa: "empresa-1",
  id_criador: "user-1",
  tipo_criador: "FUNCIONARIO",
  visibilidade: "EMPRESA",
  instrucoes: "Instruções",
  modelo_recomendado: "modelo",
  tools_json: JSON.stringify([
    { nome: "crm_leads_list", versao: 1 },
    { nome: "crm_lead_create", versao: 1 },
    { nome: "crm_lead_product_remove", versao: 1 },
    { nome: "crm_receipts_summary", versao: 1 },
  ]),
  autonomia: JSON.stringify({
    read: "AUTONOMA",
    write: "APROVAR",
    sensitive: "APROVAR",
    destructive: "APROVAR",
    financial_write: "APROVAR",
  }),
  modo: "SELECAO",
  versao_publicada_id: null,
};

function porta(): PortaTesteAgente {
  return { executar: vi.fn<PortaTesteAgente["executar"]>().mockResolvedValue({ ok: true, dados: { leads: [] } }) };
}

describe("teste manual de agente", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.agente.findFirst).mockResolvedValue(agente as never);
  });

  it("executa leitura pelo registry injetado com o titular atual, não o criador", async () => {
    const adaptador = porta();

    const resultado = await testarAgente(contexto, "agente-1", {
      tool: "crm_leads_list",
      argumentos: { limite: 2 },
      dry_run: true,
    }, adaptador);

    expect(resultado).toMatchObject({
      ok: true,
      dados: { teste: { resultado: "SUCESSO", decisao: "AUTONOMA", correlation_id: "corr-teste" } },
    });
    expect(adaptador.executar).toHaveBeenCalledWith(expect.objectContaining({
      contexto: expect.objectContaining({
        id_titular: "user-2",
        id_agente: "agente-1",
        permitir_outbound_whatsapp: false,
      }),
      nome: "crm_leads_list",
      argumentos: { limite: 2 },
      dryRun: false,
    }));
  });

  it("usa dry-run obrigatório para escrita e informa a decisão de aprovação", async () => {
    const adaptador = porta();

    const resultado = await testarAgente(contexto, "agente-1", {
      tool: "crm_lead_create",
      argumentos: { nome: "Lead" },
      dry_run: true,
    }, adaptador);

    expect(resultado).toMatchObject({
      ok: true,
      dados: { teste: { dry_run: true, decisao: "APROVAR" } },
    });
    expect(adaptador.executar).toHaveBeenCalledWith(expect.objectContaining({
      nome: "crm_lead_create",
      dryRun: true,
    }));
  });

  it("respeita escrita AUTONOMA sem rebaixar a decisão do perfil", async () => {
    const adaptador = porta();
    vi.mocked(prisma.agente.findFirst).mockResolvedValue({
      ...agente,
      autonomia: JSON.stringify({ ...JSON.parse(agente.autonomia), write: "AUTONOMA" }),
    } as never);

    const resultado = await testarAgente(contexto, "agente-1", {
      tool: "crm_lead_create",
      argumentos: {},
      dry_run: true,
    }, adaptador);

    expect(resultado).toMatchObject({ ok: true, dados: { teste: { decisao: "AUTONOMA" } } });
  });

  it("mantém execução real como ação explícita e separada do dry-run", async () => {
    const adaptador = porta();

    await testarAgente(contexto, "agente-1", {
      tool: "crm_lead_create",
      argumentos: {},
      dry_run: false,
      chave_idempotencia: "550e8400-e29b-41d4-a716-446655440000",
    }, adaptador);

    expect(adaptador.executar).toHaveBeenCalledWith(expect.objectContaining({
      dryRun: false,
      chaveIdempotencia: "550e8400-e29b-41d4-a716-446655440000",
    }));
  });

  it("exige confirmação e nunca executa destruição real no teste manual", async () => {
    const adaptador = porta();

    const semConfirmacao = await testarAgente(contexto, "agente-1", {
      tool: "crm_lead_product_remove",
      argumentos: {},
      dry_run: true,
    }, adaptador);
    const real = await testarAgente(contexto, "agente-1", {
      tool: "crm_lead_product_remove",
      argumentos: {},
      dry_run: false,
      confirmar_destrutiva: true,
    }, adaptador);

    expect(semConfirmacao).toMatchObject({ ok: false, codigo: "VALIDACAO" });
    expect(real).toMatchObject({ ok: false, codigo: "VALIDACAO" });
    expect(adaptador.executar).not.toHaveBeenCalled();
  });

  it("nega tool fora do perfil do agente ou das permissões do titular atual", async () => {
    const adaptador = porta();

    const foraDoAgente = await testarAgente(contexto, "agente-1", {
      tool: "crm_stages_list",
      argumentos: {},
      dry_run: true,
    }, adaptador);
    const foraDoTitular = await testarAgente(contexto, "agente-1", {
      tool: "crm_receipts_summary",
      argumentos: {},
      dry_run: true,
    }, adaptador);

    expect(foraDoAgente).toMatchObject({ ok: false, codigo: "SEM_PERMISSAO" });
    expect(foraDoTitular).toMatchObject({ ok: false, codigo: "SEM_PERMISSAO" });
    expect(adaptador.executar).not.toHaveBeenCalled();
  });
});
