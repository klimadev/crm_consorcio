import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoOperacao } from "@/lib/dominio";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    lead: { findFirst: vi.fn<any>(), update: vi.fn<any>() },
    estagioFunil: { findFirst: vi.fn<any>() },
    $transaction: vi.fn<any>(),
  },
}));
vi.mock("@/lib/permissoes", () => ({ whereLeadsPorPerfil: vi.fn<any>() }));
vi.mock("@/lib/whatsapp-automations", () => ({
  executarAutomacoesLeadStageChanged: vi.fn<any>().mockResolvedValue(undefined),
  cancelarAgendamentosPorLead: vi.fn<any>().mockResolvedValue(undefined),
}));

import { prisma } from "@/lib/prisma";
import { whereLeadsPorPerfil } from "@/lib/permissoes";
import { cancelarAgendamentosPorLead, executarAutomacoesLeadStageChanged } from "@/lib/whatsapp-automations";
import { moverLead } from "./movimento";

const contexto: ContextoOperacao = {
  id_usuario: "func-1",
  id_titular: "func-1",
  tipo_titular: "FUNCIONARIO",
  id_empresa: "emp-1",
  perfil: "GERENTE",
  id_pdv: "pdv-1",
  id_chave_api: "key-1",
  id_agente: null,
  origem: "MCP",
  correlation_id: "corr-1",
  permitir_outbound_whatsapp: false,
};

function configurarLead() {
  vi.mocked(whereLeadsPorPerfil).mockResolvedValue({ id_empresa: "emp-1" });
  vi.mocked(prisma.lead.findFirst).mockResolvedValue({
    id: "lead-1",
    nome: "Lead",
    telefone: "11999999999",
    estagio: { id: "est-1", nome: "Proposta", tipo: "ABERTO" },
    funcionario: { id_pdv: "pdv-1" },
    aprovado_em: null,
    aprovado_por: null,
  } as never);
  vi.mocked(prisma.estagioFunil.findFirst).mockResolvedValue({
    id: "est-2",
    nome: "Em Atendimento",
    tipo: "ABERTO",
  } as never);
}

describe("transição de estágio no núcleo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    configurarLead();
  });

  it("mantém cancelamento amplo e automações outbound somente no contexto WEB", async () => {
    vi.mocked(prisma.lead.update).mockResolvedValue({ id: "lead-1", id_estagio: "est-2" } as never);

    const resultado = await moverLead.executar(
      { ...contexto, origem: "WEB", permitir_outbound_whatsapp: true },
      { id: "lead-1", id_estagio: "est-2" },
    );

    expect(resultado).toMatchObject({ ok: true, dados: { lead: { id_estagio: "est-2" } } });
    expect(cancelarAgendamentosPorLead).toHaveBeenCalledWith(expect.objectContaining({
      idLead: "lead-1",
      idEstagioSaindo: "est-1",
    }));
    expect(executarAutomacoesLeadStageChanged).toHaveBeenCalledOnce();
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("MCP move e cancela somente agendamentos incompatíveis do próprio lead na mesma transação", async () => {
    const tx = {
      lead: { update: vi.fn<any>().mockResolvedValue({ id: "lead-1", id_estagio: "est-2" }) },
      whatsappAutomacaoAgendamento: { updateMany: vi.fn<any>().mockResolvedValue({ count: 1 }) },
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (callback: unknown) =>
      (callback as (tx: unknown) => Promise<unknown>)(tx));

    const resultado = await moverLead.executar(contexto, { id: "lead-1", id_estagio: "est-2" });

    expect(resultado).toMatchObject({ ok: true });
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(tx.whatsappAutomacaoAgendamento.updateMany).toHaveBeenCalledWith({
      where: {
        id_empresa: "emp-1",
        id_lead: "lead-1",
        status: { in: ["PENDENTE", "PROCESSANDO"] },
        id_estagio_trigger: { not: "est-2" },
      },
      data: { status: "CANCELADO", erro_ultimo: "Lead mudou de estágio via MCP." },
    });
    expect(cancelarAgendamentosPorLead).not.toHaveBeenCalled();
    expect(executarAutomacoesLeadStageChanged).not.toHaveBeenCalled();
  });

  it("dry-run nunca dispara outbound mesmo se o contexto original permitir", async () => {
    const tx = {
      lead: { update: vi.fn<any>().mockResolvedValue({ id: "lead-1", id_estagio: "est-2" }) },
      whatsappAutomacaoAgendamento: { updateMany: vi.fn<any>().mockResolvedValue({ count: 1 }) },
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (callback: unknown) =>
      (callback as (tx: unknown) => Promise<unknown>)(tx));

    const resultado = await moverLead.executar(
      { ...contexto, dry_run: true, permitir_outbound_whatsapp: true },
      { id: "lead-1", id_estagio: "est-2" },
    );

    expect(resultado).toMatchObject({ ok: true });
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(cancelarAgendamentosPorLead).not.toHaveBeenCalled();
    expect(executarAutomacoesLeadStageChanged).not.toHaveBeenCalled();
  });

  it("falha a movimentação MCP quando a proteção transacional falha", async () => {
    const tx = {
      lead: { update: vi.fn<any>().mockResolvedValue({ id: "lead-1" }) },
      whatsappAutomacaoAgendamento: { updateMany: vi.fn<any>().mockRejectedValue(new Error("falha")) },
    };
    vi.mocked(prisma.$transaction).mockImplementation(async (callback: unknown) =>
      (callback as (tx: unknown) => Promise<unknown>)(tx));
    const erroConsole = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const resultado = await moverLead.executar(contexto, { id: "lead-1", id_estagio: "est-2" });

    expect(resultado).toMatchObject({ ok: false, codigo: "ERRO_INTERNO" });
    expect(executarAutomacoesLeadStageChanged).not.toHaveBeenCalled();
    erroConsole.mockRestore();
  });
});
