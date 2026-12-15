import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoOperacao } from "@/lib/dominio";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    metaNova: { count: vi.fn<any>(), findMany: vi.fn<any>(), findFirst: vi.fn<any>(), create: vi.fn<any>(), update: vi.fn<any>() },
    pdv: { findFirst: vi.fn<any>() }, parcela: { aggregate: vi.fn<any>() }, lead: { findMany: vi.fn<any>() },
  },
}));
vi.mock("@/lib/metas", () => ({
  prismaMetas: { meta: { findFirst: vi.fn<any>() } }, metaInclude: {},
  podeVisualizarMeta: vi.fn<any>(), calcularProgressoMeta: vi.fn<any>(),
}));

import { prisma } from "@/lib/prisma";
import { prismaMetas } from "@/lib/metas";
import { metasOperacoes } from "./operacoes";

const base: ContextoOperacao = {
  id_usuario: "user-1", id_titular: "user-1", tipo_titular: "FUNCIONARIO", id_empresa: "emp-1",
  perfil: "GERENTE", id_pdv: "pdv-1", id_chave_api: null, id_agente: null,
  origem: "MCP", correlation_id: "corr-1", permitir_outbound_whatsapp: false,
};

describe("operações de metas", () => {
  beforeEach(() => vi.clearAllMocks());

  it("GERENTE não consulta ranking de outro PDV", async () => {
    const resultado = await metasOperacoes.ranking.executar(base, { id_equipe: "pdv-2" });
    expect(resultado).toMatchObject({ ok: false, codigo: "SEM_PERMISSAO" });
    expect(prisma.metaNova.findMany).not.toHaveBeenCalled();
  });

  it("GERENTE sem PDV não lista metas da empresa", async () => {
    const resultado = await metasOperacoes.listar.executar({ ...base, id_pdv: null }, {});
    expect(resultado).toMatchObject({ ok: false, codigo: "SEM_PERMISSAO" });
    expect(prisma.metaNova.findMany).not.toHaveBeenCalled();
  });

  it("com pagina/limite pagina no banco e devolve total/total_paginas", async () => {
    vi.mocked(prisma.metaNova.count).mockResolvedValue(25);
    vi.mocked(prisma.metaNova.findMany).mockResolvedValue([] as never);
    const resultado = await metasOperacoes.listar.executar({ ...base, perfil: "EMPRESA", id_pdv: null }, { pagina: 2, limite: 10 });
    expect(resultado).toMatchObject({ ok: true, dados: { metas: [], total: 25, pagina: 2, limite: 10, total_paginas: 3, tem_mais: true } });
    expect(prisma.metaNova.count).toHaveBeenCalled();
    expect(prisma.metaNova.findMany).toHaveBeenCalledWith(expect.objectContaining({ skip: 10, take: 10 }));
  });

  it("cria meta somente no próprio PDV", async () => {
    const entrada = { id_equipe: "pdv-2", tipo_meta: "VALOR", origem: "PAGAMENTOS", alvo: 1000, semana: 1, mes_referencia: "2026-11" };
    const resultado = await metasOperacoes.criar.executar(base, entrada);
    expect(resultado).toMatchObject({ ok: false, codigo: "SEM_PERMISSAO" });
    expect(prisma.metaNova.create).not.toHaveBeenCalled();
  });

  it("rejeita atualização vazia mesmo com id", async () => {
    vi.mocked(prisma.metaNova.findFirst).mockResolvedValue({ id: "meta-1", id_equipe: "pdv-1" } as never);
    const resultado = await metasOperacoes.atualizar.executar(base, { id: "meta-1" });
    expect(resultado).toMatchObject({ ok: false, codigo: "VALIDACAO" });
    expect(prisma.metaNova.update).not.toHaveBeenCalled();
  });

  it("atualiza uma meta do próprio PDV", async () => {
    const atual = { id: "meta-1", id_equipe: "pdv-1", semana: 1, mes_referencia: "2026-11" };
    const atualizada = {
      ...atual, id_empresa: "emp-1", titulo: "Nova", tipo_meta: "VALOR", origem: "PAGAMENTOS", alvo: 1000,
      data_inicio: new Date("2026-11-01"), data_fim: new Date("2026-11-07"), ativo: false,
      criado_em: new Date("2026-11-01"), atualizado_em: new Date("2026-11-02"), equipe: null,
    };
    vi.mocked(prisma.metaNova.findFirst).mockResolvedValue(atual as never);
    vi.mocked(prisma.metaNova.update).mockResolvedValue(atualizada as never);
    const resultado = await metasOperacoes.atualizar.executar(base, { id: "meta-1", titulo: "Nova" });
    expect(resultado).toMatchObject({ ok: true, dados: { meta: { id: "meta-1", titulo: "Nova" } } });
  });

  it("EMPRESA não move meta para equipe de outro tenant", async () => {
    vi.mocked(prisma.metaNova.findFirst).mockResolvedValue({ id: "meta-1", id_equipe: "pdv-1", semana: 1, mes_referencia: "2026-11" } as never);
    vi.mocked(prisma.pdv.findFirst).mockResolvedValue(null);
    const resultado = await metasOperacoes.atualizar.executar({ ...base, perfil: "EMPRESA", id_pdv: null }, { id: "meta-1", id_equipe: "pdv-externo" });
    expect(resultado).toMatchObject({ ok: false, codigo: "VALIDACAO" });
    expect(prisma.pdv.findFirst).toHaveBeenCalledWith({ where: { id: "pdv-externo", id_empresa: "emp-1" }, select: { id: true } });
    expect(prisma.metaNova.update).not.toHaveBeenCalled();
  });

  it("desativa por soft delete após validar o escopo", async () => {
    vi.mocked(prisma.metaNova.findFirst).mockResolvedValue({ id: "meta-1", id_equipe: "pdv-1" } as never);
    vi.mocked(prisma.metaNova.update).mockResolvedValue({ id: "meta-1", ativo: false } as never);
    const resultado = await metasOperacoes.desativar.executar(base, { id: "meta-1" });
    expect(resultado).toEqual({ ok: true, dados: { ok: true } });
    expect(prisma.metaNova.update).toHaveBeenCalledWith({ where: { id: "meta-1" }, data: { ativo: false } });
  });

  it("consulta progresso de MetaNova somente quando a meta é visível", async () => {
    const meta = {
      id: "meta-1", id_empresa: "emp-1", id_equipe: "pdv-1", titulo: "Meta", tipo_meta: "VALOR", origem: "PAGAMENTOS",
      alvo: 1000, semana: 1, mes_referencia: "2026-11", data_inicio: new Date("2026-11-01"), data_fim: new Date("2026-11-07"),
      ativo: true, criado_em: new Date("2026-11-01"), atualizado_em: new Date("2026-11-01"), equipe: null,
    };
    vi.mocked(prisma.metaNova.findFirst).mockResolvedValue(meta as never);
    vi.mocked(prisma.parcela.aggregate).mockResolvedValue({ _sum: { valor: 250 } });
    const resultado = await metasOperacoes.progresso.executar(base, { id: "meta-1" });
    expect(resultado).toMatchObject({ ok: true, dados: { id_meta: "meta-1", realizado: 250, percentual: 25 } });
    expect(prisma.metaNova.findFirst).toHaveBeenCalledWith({ where: { id: "meta-1", id_empresa: "emp-1" }, include: { equipe: { select: { id: true, nome: true } } } });
    expect(prismaMetas.meta.findFirst).not.toHaveBeenCalled();
  });

  it("nega progresso de MetaNova fora do PDV do GERENTE", async () => {
    vi.mocked(prisma.metaNova.findFirst).mockResolvedValue({ id: "meta-1", id_equipe: "pdv-2" } as never);
    const resultado = await metasOperacoes.progresso.executar(base, { id: "meta-1" });
    expect(resultado).toMatchObject({ ok: false, codigo: "SEM_PERMISSAO" });
  });
});
