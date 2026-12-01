import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoOperacao } from "@/lib/dominio";
import { executarToolMcp } from "@/lib/mcp/registro";
import { executarMutacaoAuditada, registrarAuditoriaMcp } from "@/lib/mcp/auditoria";
import { consumirAprovacaoMcp, solicitarAprovacaoMcp } from "@/lib/mcp/aprovacao";
import { executarComIdempotenciaMcp } from "@/lib/mcp/idempotencia";
import type { ChamadaTesteAgente } from "./teste";
import { criarPortaTesteAgente } from "./porta-teste";

vi.mock("@/lib/mcp/registro-completo", () => ({ REGISTRO_MCP: {} }));
vi.mock("@/lib/mcp/registro", () => ({ executarToolMcp: vi.fn<any>() }));
vi.mock("@/lib/mcp/auditoria", () => ({
  registrarAuditoriaMcp: vi.fn<any>().mockResolvedValue(undefined),
  executarMutacaoAuditada: vi.fn<any>(),
}));
vi.mock("@/lib/mcp/aprovacao", () => ({
  solicitarAprovacaoMcp: vi.fn<any>(),
  consumirAprovacaoMcp: vi.fn<any>(),
}));
vi.mock("@/lib/mcp/idempotencia", () => ({ executarComIdempotenciaMcp: vi.fn<any>() }));

const contexto: ContextoOperacao = {
  id_usuario: "empresa-1",
  id_titular: "empresa-1",
  tipo_titular: "CONTA_EMPRESA",
  id_empresa: "empresa-1",
  perfil: "EMPRESA",
  id_pdv: null,
  id_chave_api: "chave-1",
  id_agente: "agente-1",
  origem: "MCP",
  correlation_id: "corr-1",
  permitir_outbound_whatsapp: false,
};

function chamada(overrides: Partial<ChamadaTesteAgente> = {}): ChamadaTesteAgente {
  return {
    contexto,
    nome: "crm_lead_create",
    versao: 1,
    categoria: "write",
    argumentos: { nome: "Lead" },
    dryRun: false,
    chaveIdempotencia: "550e8400-e29b-41d4-a716-446655440000",
    autonomia: "AUTONOMA",
    idAgenteVersao: "versao-1",
    ...overrides,
  };
}

describe("porta real de teste de agente", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(executarToolMcp).mockResolvedValue({ ok: true, dados: { lead: { id: "lead-1" } } });
    vi.mocked(registrarAuditoriaMcp).mockResolvedValue(undefined as never);
    vi.mocked(executarMutacaoAuditada).mockImplementation(async (_contexto, _dados, mutacao) =>
      mutacao({ id: "tx" } as never));
    vi.mocked(executarComIdempotenciaMcp).mockImplementation(async (_tx, _contexto, _entrada, mutacao) => ({
      resultado: await mutacao(),
      idempotente: false,
    }));
  });

  it("usa o registry sem dry-run para leituras reais", async () => {
    const porta = criarPortaTesteAgente();

    await expect(porta.executar(chamada({
      nome: "crm_leads_list",
      categoria: "read",
      argumentos: {},
      dryRun: false,
      chaveIdempotencia: undefined,
    }))).resolves.toMatchObject({ ok: true });

    expect(executarToolMcp).toHaveBeenCalledWith(expect.objectContaining({
      nome: "crm_leads_list",
      dryRun: false,
    }));
    expect(executarComIdempotenciaMcp).not.toHaveBeenCalled();
  });

  it("faz dry-run na mesma transação de idempotência e auditoria", async () => {
    const porta = criarPortaTesteAgente();

    await porta.executar(chamada({ dryRun: true, autonomia: "APROVAR" }));

    expect(executarToolMcp).toHaveBeenCalledWith(expect.objectContaining({ dryRun: true }));
    expect(executarMutacaoAuditada).toHaveBeenCalledWith(
      contexto,
      expect.objectContaining({ dryRun: true, decisao: "APROVACAO_NECESSARIA" }),
      expect.any(Function),
      expect.objectContaining({ dryRun: true }),
    );
    expect(executarComIdempotenciaMcp).toHaveBeenCalledWith(
      { id: "tx" }, contexto, expect.any(Object), expect.any(Function),
    );
    expect(solicitarAprovacaoMcp).not.toHaveBeenCalled();
  });

  it("execução real que exige aprovação usa a porta existente sem mutar domínio", async () => {
    vi.mocked(solicitarAprovacaoMcp).mockResolvedValue({
      id: "aprovacao-1",
      tipo_recurso: "leads",
      id_recurso: null,
      resumo_redigido: "Criar lead",
      expira_em: new Date("2026-11-27T13:00:00.000Z"),
    } as never);
    const porta = criarPortaTesteAgente();

    const resultado = await porta.executar(chamada({ autonomia: "APROVAR" }));

    expect(resultado).toMatchObject({
      ok: false,
      codigo: "APROVACAO_NECESSARIA",
      detalhes: { solicitacao_id: "aprovacao-1" },
    });
    expect(solicitarAprovacaoMcp).toHaveBeenCalledOnce();
    expect(executarToolMcp).not.toHaveBeenCalled();
    expect(executarMutacaoAuditada).not.toHaveBeenCalled();
  });

  it("execução real autônoma mantém auditoria e idempotência na mesma transação", async () => {
    const porta = criarPortaTesteAgente();

    await expect(porta.executar(chamada())).resolves.toMatchObject({ ok: true });

    expect(executarMutacaoAuditada).toHaveBeenCalledOnce();
    expect(executarComIdempotenciaMcp).toHaveBeenCalledWith(
      { id: "tx" },
      contexto,
      expect.objectContaining({ chave: chamada().chaveIdempotencia }),
      expect.any(Function),
    );
    expect(executarToolMcp).toHaveBeenCalledWith(expect.objectContaining({ dryRun: false }));
  });

  it("consome aprovação existente dentro da mutação idempotente", async () => {
    const porta = criarPortaTesteAgente();

    await porta.executar(chamada({ autonomia: "APROVAR", aprovacaoId: "aprovacao-1" }));

    expect(consumirAprovacaoMcp).toHaveBeenCalledWith(
      { id: "tx" },
      contexto,
      expect.objectContaining({ aprovacaoId: "aprovacao-1" }),
    );
    expect(executarToolMcp).toHaveBeenCalledOnce();
  });

  it("não contorna vínculos normais quando falta key ou versão publicada", async () => {
    const porta = criarPortaTesteAgente();

    const semKey = await porta.executar(chamada({
      contexto: { ...contexto, id_chave_api: null },
    }));
    const semVersao = await porta.executar(chamada({ idAgenteVersao: null }));

    expect(semKey).toMatchObject({ ok: false, codigo: "SEM_PERMISSAO" });
    expect(semVersao).toMatchObject({ ok: false, codigo: "CONFLITO" });
    expect(executarToolMcp).not.toHaveBeenCalled();
  });
});
