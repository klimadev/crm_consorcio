import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoOperacao } from "@/lib/dominio";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    agente: {
      findMany: vi.fn<(...args: never[]) => unknown>(),
      findFirst: vi.fn<(...args: never[]) => unknown>(),
      create: vi.fn<(...args: never[]) => unknown>(),
      update: vi.fn<(...args: never[]) => unknown>(),
      delete: vi.fn<(...args: never[]) => unknown>(),
    },
    agenteVersao: { aggregate: vi.fn<(...args: never[]) => unknown>(), create: vi.fn<(...args: never[]) => unknown>() },
    $transaction: vi.fn<(...args: never[]) => unknown>(),
  },
}));

import { prisma } from "@/lib/prisma";
import {
  atualizarAgente,
  criarAgente,
  excluirAgente,
  listarAgentes,
  publicarAgente,
} from "./operacoes";

const contexto: ContextoOperacao = {
  id_usuario: "user-1",
  id_titular: "user-1",
  tipo_titular: "FUNCIONARIO",
  id_empresa: "empresa-1",
  perfil: "COLABORADOR",
  id_pdv: "pdv-1",
  id_chave_api: null,
  id_agente: null,
  origem: "WEB",
  correlation_id: "corr-1",
  permitir_outbound_whatsapp: true,
};

const entrada = {
  nome: "Analista",
  descricao: "Analisa leads",
  instrucoes: "Analise somente os leads visíveis ao titular.",
  modelo_recomendado: "modelo-1",
  tools: [{ nome: "crm_leads_list", versao: 1 as const }],
  autonomia: {
    read: "APROVAR" as const,
    write: "AUTONOMA" as const,
    sensitive: "AUTONOMA" as const,
    destructive: "AUTONOMA" as const,
    financial_write: "AUTONOMA" as const,
  },
  modo: "SELECAO" as const,
  visibilidade: "PESSOAL" as const,
  preset_id: "analise-leads",
};

function row(dados: Record<string, unknown> = {}) {
  return {
    id: "agente-1",
    id_empresa: "empresa-1",
    id_criador: "user-1",
    tipo_criador: "FUNCIONARIO",
    nome: entrada.nome,
    descricao: entrada.descricao,
    visibilidade: "PESSOAL",
    instrucoes: entrada.instrucoes,
    modelo_recomendado: entrada.modelo_recomendado,
    tools_json: JSON.stringify(entrada.tools),
    autonomia: JSON.stringify(entrada.autonomia),
    modo: "SELECAO",
    estado: "RASCUNHO",
    preset_id: "analise-leads",
    versao_publicada_id: null,
    criado_em: new Date("2026-11-27T10:00:00Z"),
    atualizado_em: new Date("2026-11-27T10:00:00Z"),
    versoes: [],
    ...dados,
  };
}

describe("domínio de agentes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.$transaction).mockImplementation(async (callback) =>
      callback(prisma as never),
    );
  });

  it("cria rascunho do titular sem publicar e força autonomia segura", async () => {
    vi.mocked(prisma.agente.create).mockResolvedValue(row() as never);

    const resultado = await criarAgente(contexto, entrada);

    expect(resultado).toMatchObject({ ok: true, dados: { agente: { estado: "RASCUNHO" } } });
    expect(prisma.agente.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        id_criador: "user-1",
        tipo_criador: "FUNCIONARIO",
        estado: "RASCUNHO",
        versao_publicada_id: null,
        preset_id: "analise-leads",
        autonomia: JSON.stringify({
          read: "AUTONOMA",
          write: "AUTONOMA",
          sensitive: "APROVAR",
          destructive: "APROVAR",
          financial_write: "APROVAR",
        }),
      }),
    }));
    expect(prisma.agenteVersao.create).not.toHaveBeenCalled();
  });

  it("rejeita tools fora da allowlist ou com versão incompatível", async () => {
    const desconhecida = await criarAgente(contexto, {
      ...entrada,
      tools: [{ nome: "crm_whatsapp_send", versao: 1 }],
    });
    const versao = await criarAgente(contexto, {
      ...entrada,
      tools: [{ nome: "crm_leads_list", versao: 2 }],
    });

    expect(desconhecida).toMatchObject({ ok: false, codigo: "VALIDACAO" });
    expect(versao).toMatchObject({ ok: false, codigo: "VALIDACAO" });
    expect(prisma.agente.create).not.toHaveBeenCalled();
  });

  it("lista somente pessoais do titular e compartilhados da empresa", async () => {
    vi.mocked(prisma.agente.findMany).mockResolvedValue([
      row(),
      row({ id: "agente-2", id_criador: "user-2", visibilidade: "EMPRESA" }),
    ] as never);

    const resultado = await listarAgentes(contexto);

    expect(prisma.agente.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        id_empresa: "empresa-1",
        OR: [
          { visibilidade: "EMPRESA" },
          { visibilidade: "PESSOAL", id_criador: "user-1", tipo_criador: "FUNCIONARIO" },
        ],
      },
    }));
    expect(resultado).toMatchObject({
      ok: true,
      dados: { agentes: [{ pode_editar: true }, { pode_editar: false }] },
    });
  });

  it("edita o rascunho sem alterar a versão publicada nem desativar o agente", async () => {
    const publicado = row({
      estado: "PUBLICADO",
      versao_publicada_id: "versao-1",
      versoes: [{ id: "versao-1", numero: 1, criado_em: new Date("2026-11-27T09:00:00Z") }],
    });
    vi.mocked(prisma.agente.findFirst).mockResolvedValue(publicado as never);
    vi.mocked(prisma.agente.update).mockResolvedValue(row({
      estado: "PUBLICADO",
      versao_publicada_id: "versao-1",
      instrucoes: "Novo rascunho",
      versoes: publicado.versoes,
    }) as never);

    const resultado = await atualizarAgente(contexto, "agente-1", { instrucoes: "Novo rascunho" });

    expect(resultado).toMatchObject({ ok: true });
    expect(prisma.agente.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { instrucoes: "Novo rascunho" },
    }));
    expect(prisma.agenteVersao.create).not.toHaveBeenCalled();
  });

  it("não revela nem permite editar agente pessoal de outro titular", async () => {
    vi.mocked(prisma.agente.findFirst).mockResolvedValue(null);

    const resultado = await atualizarAgente(
      { ...contexto, id_titular: "user-2" },
      "agente-1",
      { nome: "Invasão" },
    );

    expect(resultado).toMatchObject({ ok: false, codigo: "NAO_ENCONTRADO" });
    expect(prisma.agente.update).not.toHaveBeenCalled();
  });

  it("nega edição compartilhada a GERENTE que não é criador", async () => {
    vi.mocked(prisma.agente.findFirst).mockResolvedValue(row({
      id_criador: "user-2",
      visibilidade: "EMPRESA",
    }) as never);

    const resultado = await atualizarAgente(
      { ...contexto, perfil: "GERENTE" },
      "agente-1",
      { nome: "Novo nome" },
    );

    expect(resultado).toMatchObject({ ok: false, codigo: "SEM_PERMISSAO" });
    expect(prisma.agente.update).not.toHaveBeenCalled();
  });

  it("publica snapshot imutável numerado e mantém o rascunho posterior separado", async () => {
    vi.mocked(prisma.agente.findFirst).mockResolvedValue(row() as never);
    vi.mocked(prisma.agenteVersao.aggregate).mockResolvedValue({ _max: { numero: 2 } } as never);
    vi.mocked(prisma.agenteVersao.create).mockResolvedValue({
      id: "versao-3",
      numero: 3,
      criado_em: new Date("2026-11-27T11:00:00Z"),
    } as never);
    vi.mocked(prisma.agente.update).mockResolvedValue(row({
      estado: "PUBLICADO",
      versao_publicada_id: "versao-3",
      versoes: [{ id: "versao-3", numero: 3, criado_em: new Date("2026-11-27T11:00:00Z") }],
    }) as never);

    const resultado = await publicarAgente(contexto, "agente-1");

    expect(resultado).toMatchObject({ ok: true, dados: { versao: 3 } });
    expect(prisma.agenteVersao.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        id_agente: "agente-1",
        numero: 3,
        instrucoes: entrada.instrucoes,
        snapshot_json: expect.stringContaining('"nome":"Analista"'),
      }),
    }));
    expect(prisma.agente.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { estado: "PUBLICADO", versao_publicada_id: "versao-3" },
    }));
  });

  it("não reativa um perfil que nunca foi publicado", async () => {
    vi.mocked(prisma.agente.findFirst).mockResolvedValue(row({ estado: "INATIVO" }) as never);

    const resultado = await atualizarAgente(contexto, "agente-1", { estado: "PUBLICADO" });

    expect(resultado).toMatchObject({ ok: false, codigo: "CONFLITO" });
    expect(prisma.agente.update).not.toHaveBeenCalled();
  });

  it("permite EMPRESA editar agente compartilhado de outro criador", async () => {
    const compartilhado = row({ id_criador: "user-2", visibilidade: "EMPRESA" });
    vi.mocked(prisma.agente.findFirst).mockResolvedValue(compartilhado as never);
    vi.mocked(prisma.agente.update).mockResolvedValue(compartilhado as never);

    const resultado = await atualizarAgente(
      { ...contexto, id_titular: "admin-1", perfil: "EMPRESA" },
      "agente-1",
      { nome: "Editado pela empresa" },
    );

    expect(resultado).toMatchObject({ ok: true });
    expect(prisma.agente.update).toHaveBeenCalled();
  });

  it("marca perfil incompatível quando uma tool deixou a allowlist", async () => {
    vi.mocked(prisma.agente.findMany).mockResolvedValue([
      row({ tools_json: JSON.stringify([{ nome: "crm_removida", versao: 1 }]) }),
    ] as never);

    const resultado = await listarAgentes(contexto);

    expect(resultado).toMatchObject({
      ok: true,
      dados: { agentes: [{ compativel: false, tools: [] }] },
    });
  });

  it("exclui somente rascunho nunca publicado", async () => {
    vi.mocked(prisma.agente.findFirst).mockResolvedValue(row() as never);

    const resultado = await excluirAgente(contexto, "agente-1");

    expect(resultado).toEqual({ ok: true, dados: { id: "agente-1" } });
    expect(prisma.agente.delete).toHaveBeenCalledWith({ where: { id: "agente-1" } });
  });
});
