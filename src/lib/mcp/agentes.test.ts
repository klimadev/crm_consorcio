import { beforeEach, describe, expect, it, vi } from "vitest";
import { listarAgentesMcp, resolverAgenteMcp } from "@/lib/mcp/agentes";
import { contextoMcp } from "@/lib/contexto-operacao";
import { prisma } from "@/lib/prisma";
import { IDENTIDADES_TESTE } from "@/test/fixtures/autorizacao";

const identidade = IDENTIDADES_TESTE.CONTA_EMPRESA;
const contexto = contextoMcp({
  sessao: identidade.sessao,
  titular: { id: identidade.id_titular, tipo: identidade.tipo_titular },
  idChaveApi: "chave-1",
  idAgente: "agente-padrao",
});

function agenteRow(estado = "PUBLICADO") {
  return {
    id: "agente-padrao",
    id_empresa: identidade.sessao.id_empresa,
    id_criador: identidade.id_titular,
    tipo_criador: identidade.tipo_titular,
    nome: "Rascunho atual",
    descricao: "Rascunho atual",
    visibilidade: "PESSOAL",
    instrucoes: "Instrução de rascunho",
    modelo_recomendado: "modelo-draft",
    tools_json: JSON.stringify([{ nome: "crm_lead_create", versao: 1 }]),
    autonomia: "{}",
    modo: "SELECAO",
    estado,
    versao_publicada_id: "versao-1",
    criado_em: new Date(),
    atualizado_em: new Date(),
    versoes: [{
      id: "versao-1",
      numero: 1,
      criado_em: new Date(),
      instrucoes: "Instrução publicada",
      modelo_recomendado: "modelo-publicado",
      tools_json: JSON.stringify([{ nome: "crm_leads_list", versao: 1 }]),
      autonomia: JSON.stringify({ read: "AUTONOMA" }),
      snapshot_json: JSON.stringify({ nome: "Agente publicado", descricao: "Versão imutável" }),
    }],
  };
}

describe("agentes MCP", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("usa o agente padrão e o snapshot publicado, não o rascunho", async () => {
    expect.hasAssertions();
    vi.spyOn(prisma.agente, "findFirst").mockResolvedValue(agenteRow() as never);

    const agente = await resolverAgenteMcp(contexto, null);

    expect(agente).toMatchObject({
      id: "agente-padrao",
      versaoId: "versao-1",
      nome: "Agente publicado",
      instrucoes: "Instrução publicada",
      modeloRecomendado: "modelo-publicado",
      tools: ["crm_leads_list"],
    });
  });

  it("não resolve agente inativo nem lista versões não publicadas", async () => {
    expect.hasAssertions();
    vi.spyOn(prisma.agente, "findFirst").mockResolvedValue(agenteRow("INATIVO") as never);
    vi.spyOn(prisma.agente, "findMany").mockResolvedValue([
      agenteRow("INATIVO"),
      agenteRow("RASCUNHO"),
    ] as never);

    expect(await resolverAgenteMcp(contexto, null)).toBeNull();
    expect(await listarAgentesMcp(contexto)).toStrictEqual([]);
  });
});
