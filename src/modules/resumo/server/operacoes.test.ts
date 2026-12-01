import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoOperacao } from "@/lib/dominio";

vi.mock("@/lib/prisma", () => ({ prisma: { lead: { findMany: vi.fn<(...args: never[]) => unknown>() }, metaNova: { findMany: vi.fn<(...args: never[]) => unknown>() } } }));
vi.mock("@/lib/permissoes", () => ({ whereLeadsPorPerfil: vi.fn<(...args: never[]) => unknown>() }));
vi.mock("@/lib/pendencias-dinamicas", () => ({ detectarPendenciasDinamicas: vi.fn<(...args: never[]) => unknown>() }));

import { prisma } from "@/lib/prisma";
import { whereLeadsPorPerfil } from "@/lib/permissoes";
import { detectarPendenciasDinamicas } from "@/lib/pendencias-dinamicas";
import { resumoOperacoes } from "./operacoes";

const contexto: ContextoOperacao = {
  id_usuario: "colab-1", id_titular: "colab-1", tipo_titular: "FUNCIONARIO", id_empresa: "emp-1",
  perfil: "COLABORADOR", id_pdv: "pdv-1", id_chave_api: "key-1", id_agente: null, origem: "MCP",
  correlation_id: "corr-1", permitir_outbound_whatsapp: false,
};

describe("resumo do dashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks(); vi.useFakeTimers(); vi.setSystemTime(new Date("2026-04-08T12:00:00Z"));
    vi.mocked(whereLeadsPorPerfil).mockResolvedValue({ id_funcionario: "colab-1" });
    vi.mocked(prisma.lead.findMany).mockResolvedValue([]); vi.mocked(prisma.metaNova.findMany).mockResolvedValue([]);
    vi.mocked(detectarPendenciasDinamicas).mockResolvedValue([]);
  });
  afterEach(() => vi.useRealTimers());

  it("usa o escopo do titular nos leads e pendências", async () => {
    const resultado = await resumoOperacoes.resumo.executar(contexto, { periodo: "semanal" });
    expect(prisma.lead.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id_funcionario: "colab-1" } }));
    expect(detectarPendenciasDinamicas).toHaveBeenCalledWith("emp-1", "colab-1", { id_funcionario: "colab-1" });
    expect(resultado).toMatchObject({ ok: true, dados: { filtro: { periodo: { tipo: "semanal" } }, meta: { visaoIndividual: true } } });
  });
});
