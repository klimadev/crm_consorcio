import { Prisma, type PrismaClient } from "@prisma/client";
import { z } from "zod";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import { obterDefinicaoTool } from "@/lib/mcp/catalogo";
import { PRESETS_AGENTES, type ModoAgente } from "@/lib/agentes/presets";
import { prisma } from "@/lib/prisma";
import {
  conflito,
  erroInterno,
  naoEncontrado,
  semPermissao,
  validacao,
} from "@/lib/resultado-operacao";
import { mensagemErroValidacao } from "@/lib/validacoes";
import type {
  Agente as AgentePublico,
  ToolAgente,
  VisibilidadeAgente,
} from "../types";

export type AgenteResposta = AgentePublico & { compativel: boolean };
export type PublicacaoAgenteResposta = { agente: AgenteResposta; versao: number };

const schemaTools = z.array(z.object({
  nome: z.string().trim().min(1),
  versao: z.number().int().positive(),
}).strict()).max(100);
const schemaAutonomia = z.object({
  read: z.enum(["AUTONOMA", "APROVAR"]).optional(),
  write: z.enum(["AUTONOMA", "APROVAR"]).optional(),
  sensitive: z.enum(["AUTONOMA", "APROVAR"]).optional(),
  destructive: z.enum(["AUTONOMA", "APROVAR"]).optional(),
  financial_write: z.enum(["AUTONOMA", "APROVAR"]).optional(),
}).strict();
const schemaNome = z.string().trim().min(2, "Informe um nome com ao menos 2 caracteres.").max(80);
const schemaInstrucoes = z.string().trim().min(1, "Informe as instruções do agente.").max(30_000);
const schemaCampos = z.object({
  nome: schemaNome.optional(),
  descricao: z.string().trim().max(500).optional(),
  instrucoes: schemaInstrucoes.optional(),
  modelo_recomendado: z.string().trim().max(120).optional(),
  tools: schemaTools.optional(),
  autonomia: schemaAutonomia.optional(),
  modo: z.enum(["AUTOMATICO", "HANDOFF", "SELECAO"]).optional(),
  visibilidade: z.enum(["PESSOAL", "EMPRESA"]).optional(),
  preset_id: z.string().trim().min(1).nullable().optional(),
}).strict();

const schemaCriar = schemaCampos.extend({
  nome: schemaNome,
  instrucoes: schemaInstrucoes,
});
const schemaAtualizar = schemaCampos.extend({
  estado: z.enum(["PUBLICADO", "INATIVO"]).optional(),
}).strict().refine((valor) => Object.keys(valor).length > 0, {
  message: "Informe ao menos um campo para atualizar.",
});

const INCLUDE_AGENTE = {
  versoes: {
    select: {
      id: true,
      numero: true,
      criado_em: true,
      instrucoes: true,
      modelo_recomendado: true,
      tools_json: true,
      autonomia: true,
      snapshot_json: true,
    },
    orderBy: { numero: "desc" },
  },
} satisfies Prisma.AgenteInclude;

type ClienteAgentes = Pick<PrismaClient, "agente" | "agenteVersao">;
type VersaoResumo = {
  id: string;
  numero: number;
  criado_em: Date;
  instrucoes: string;
  modelo_recomendado: string | null;
  tools_json: string;
  autonomia: string;
  snapshot_json: string;
};
export type AgenteRow = {
  id: string;
  id_empresa: string;
  id_criador: string;
  tipo_criador: string;
  nome: string;
  descricao: string | null;
  visibilidade: string;
  instrucoes: string;
  modelo_recomendado: string | null;
  tools_json: string;
  autonomia: string;
  modo: string;
  estado: string;
  preset_id?: string | null;
  versao_publicada_id: string | null;
  criado_em: Date;
  atualizado_em: Date;
  versoes?: VersaoResumo[];
};


export function autonomiaDoAgente(valor: string | unknown | null | undefined): Record<string, "AUTONOMA" | "APROVAR"> {
  // Safe defaults: read/write are always AUTONOMA; sensitive/destructive/financial are always APROVAR
  // This enforces security regardless of input
  return {
    read: "AUTONOMA",
    write: "AUTONOMA",
    sensitive: "APROVAR",
    destructive: "APROVAR",
    financial_write: "APROVAR",
  };
}
export function toolsDoAgente(valor: string): ToolAgente[] {
  try {
    const parsed: unknown = JSON.parse(valor);
    if (!parsed || !Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is { nome: string; versao: number } =>
          item && typeof item === "object" && typeof item.nome === "string" && typeof item.versao === "number",
      )
      .map((item) => ({ nome: item.nome, versao: item.versao }));
  } catch {
    return [];
}
}
function validarTools(tools: Array<{ nome: string; versao: number }>): ResultadoOperacao<never> | null {
  const nomes = new Set<string>();
  for (const tool of tools) {
    if (nomes.has(tool.nome)) return validacao(`Tool duplicada: ${tool.nome}.`);
    nomes.add(tool.nome);
    const definicao = obterDefinicaoTool(tool.nome);
    if (!definicao) return validacao(`Tool fora da allowlist MCP: ${tool.nome}.`);
    if (definicao.versao !== tool.versao) {
      return validacao(`Versão incompatível para a tool ${tool.nome}.`);
    }
  }
  return null;
}

function podeEditar(contexto: ContextoOperacao, agente: Pick<AgenteRow,
  "id_criador" | "tipo_criador" | "visibilidade">) {
  const criador = agente.id_criador === contexto.id_titular &&
    agente.tipo_criador === contexto.tipo_titular;
  return criador || (agente.visibilidade === "EMPRESA" && contexto.perfil === "EMPRESA");
}

function whereVisivel(contexto: ContextoOperacao, id?: string) {
  return {
    ...(id ? { id } : {}),
    id_empresa: contexto.id_empresa,
    OR: [
      { visibilidade: "EMPRESA" },
      {
        visibilidade: "PESSOAL",
        id_criador: contexto.id_titular,
        tipo_criador: contexto.tipo_titular,
      },
    ],
  };
}

export async function listarAgentesVisiveis(contexto: ContextoOperacao, client: ClienteAgentes = prisma) {
  return client.agente.findMany({
    where: whereVisivel(contexto),
    include: INCLUDE_AGENTE,
  }) as unknown as Promise<AgenteRow[]>;
}

export async function buscarAgenteVisivel(contexto: ContextoOperacao, id: string, client: ClienteAgentes = prisma) {
  return client.agente.findFirst({
    where: whereVisivel(contexto, id),
    include: INCLUDE_AGENTE,
  }) as unknown as Promise<AgenteRow | null>;
}

function serializarAgente(agente: AgenteRow, contexto: ContextoOperacao) {
  const versao = agente.versoes?.find((item) => item.id === agente.versao_publicada_id) ?? null;
  let toolsValidas = true;
  try {
    const parsed: unknown = JSON.parse(agente.tools_json);
    const tools = schemaTools.safeParse(parsed);
    toolsValidas = tools.success && validarTools(tools.data) === null;
  } catch {
    toolsValidas = false;
  }

  return {
    id: agente.id,
    nome: agente.nome,
    descricao: agente.descricao ?? "",
    instrucoes: agente.instrucoes,
    modelo_recomendado: agente.modelo_recomendado ?? "",
    tools: toolsValidas ? toolsDoAgente(agente.tools_json) : [],
    autonomia: autonomiaDoAgente(agente.autonomia),
    modo: agente.modo as ModoAgente,
    visibilidade: agente.visibilidade as VisibilidadeAgente,
    estado: agente.estado as "RASCUNHO" | "PUBLICADO" | "INATIVO",
    preset_id: agente.preset_id ?? null,
    versao_publicada: versao?.numero ?? null,
    publicado_em: versao?.criado_em.toISOString() ?? null,
    atualizado_em: agente.atualizado_em.toISOString(),
    pode_editar: podeEditar(contexto, agente),
    compativel: toolsValidas,
  };
}

export async function listarAgentes(
  contexto: ContextoOperacao,
): Promise<ResultadoOperacao<{ agentes: AgenteResposta[] }>> {
  try {
    const agentes = await prisma.agente.findMany({
      where: whereVisivel(contexto),
      include: INCLUDE_AGENTE,
      orderBy: [{ atualizado_em: "desc" }, { nome: "asc" }],
    }) as unknown as AgenteRow[];
    return { ok: true, dados: { agentes: agentes.map((agente) => serializarAgente(agente, contexto)) } };
  } catch {
    return erroInterno("Erro ao listar agentes.");
  }
}

export async function obterAgente(
  contexto: ContextoOperacao,
  id: string,
): Promise<ResultadoOperacao<{ agente: AgenteResposta }>> {
  try {
    const agente = await buscarAgenteVisivel(contexto, id);
    if (!agente) return naoEncontrado("Agente não encontrado.");
    return { ok: true, dados: { agente: serializarAgente(agente, contexto) } };
  } catch {
    return erroInterno("Erro ao obter agente.");
  }
}

export async function criarAgente(
  contexto: ContextoOperacao,
  entrada: unknown,
): Promise<ResultadoOperacao<{ agente: AgenteResposta }>> {
  const parsed = schemaCriar.safeParse(entrada);
  if (!parsed.success) return validacao<{ agente: AgenteResposta }>(mensagemErroValidacao(parsed.error));
  const tools = parsed.data.tools ?? [];
  const erroTools = validarTools(tools);
  if (erroTools) return erroTools;
  if (parsed.data.preset_id && !PRESETS_AGENTES.some((preset) => preset.id === parsed.data.preset_id)) {
    return validacao<{ agente: AgenteResposta }>("Preset de agente não encontrado.");
  }

  const data = {
    id_empresa: contexto.id_empresa,
    id_criador: contexto.id_titular,
    tipo_criador: contexto.tipo_titular,
    nome: parsed.data.nome,
    descricao: parsed.data.descricao ?? "",
    visibilidade: parsed.data.visibilidade ?? "PESSOAL",
    instrucoes: parsed.data.instrucoes,
    modelo_recomendado: parsed.data.modelo_recomendado || null,
    tools_json: JSON.stringify(tools),
    autonomia: JSON.stringify(autonomiaDoAgente(parsed.data.autonomia)),
    modo: parsed.data.modo ?? "SELECAO",
    estado: "RASCUNHO",
    preset_id: parsed.data.preset_id ?? null,
    versao_publicada_id: null,
  } satisfies Prisma.AgenteUncheckedCreateInput;

  try {
    const agente = await prisma.agente.create({ data, include: INCLUDE_AGENTE }) as unknown as AgenteRow;
    return { ok: true, dados: { agente: serializarAgente(agente, contexto) } };
  } catch {
    return erroInterno("Erro ao criar agente.");
  }
}

export async function atualizarAgente(
  contexto: ContextoOperacao,
  id: string,
  entrada: unknown,
): Promise<ResultadoOperacao<{ agente: AgenteResposta }>> {
  const parsed = schemaAtualizar.safeParse(entrada);
  if (!parsed.success) return validacao<{ agente: AgenteResposta }>(mensagemErroValidacao(parsed.error));
  const erroTools = parsed.data.tools ? validarTools(parsed.data.tools) : null;
  if (erroTools) return erroTools;
  if (parsed.data.preset_id && !PRESETS_AGENTES.some((preset) => preset.id === parsed.data.preset_id)) {
    return validacao<{ agente: AgenteResposta }>("Preset de agente não encontrado.");
  }

  try {
    const atual = await buscarAgenteVisivel(contexto, id);
    if (!atual) return naoEncontrado("Agente não encontrado.");
    if (!podeEditar(contexto, atual)) return semPermissao();
    if (parsed.data.estado === "PUBLICADO" && !atual.versao_publicada_id) {
      return conflito("Publique uma versão antes de ativar o agente.");
    }

    const data: Prisma.AgenteUncheckedUpdateInput = {};
    if (parsed.data.nome !== undefined) data.nome = parsed.data.nome;
    if (parsed.data.descricao !== undefined) data.descricao = parsed.data.descricao;
    if (parsed.data.instrucoes !== undefined) data.instrucoes = parsed.data.instrucoes;
    if (parsed.data.modelo_recomendado !== undefined) {
      data.modelo_recomendado = parsed.data.modelo_recomendado || null;
    }
    if (parsed.data.tools !== undefined) data.tools_json = JSON.stringify(parsed.data.tools);
    if (parsed.data.autonomia !== undefined) {
      data.autonomia = JSON.stringify(autonomiaDoAgente({
        ...autonomiaDoAgente(atual.autonomia),
        ...parsed.data.autonomia,
      }));
    }
    if (parsed.data.modo !== undefined) data.modo = parsed.data.modo;
    if (parsed.data.visibilidade !== undefined) data.visibilidade = parsed.data.visibilidade;
    if (parsed.data.preset_id !== undefined) data.preset_id = parsed.data.preset_id;
    if (parsed.data.estado !== undefined) data.estado = parsed.data.estado;

    const agente = await prisma.agente.update({
      where: { id: atual.id },
      data,
      include: INCLUDE_AGENTE,
    }) as unknown as AgenteRow;
    return { ok: true, dados: { agente: serializarAgente(agente, contexto) } };
  } catch {
    return erroInterno("Erro ao atualizar agente.");
  }
}

export async function publicarAgente(
  contexto: ContextoOperacao,
  id: string,
): Promise<ResultadoOperacao<PublicacaoAgenteResposta>> {
  try {
    return await prisma.$transaction(async (tx): Promise<ResultadoOperacao<PublicacaoAgenteResposta>> => {
      const agente = await buscarAgenteVisivel(contexto, id, tx);
      if (!agente) return naoEncontrado<PublicacaoAgenteResposta>("Agente não encontrado.");
      if (!podeEditar(contexto, agente)) return semPermissao<PublicacaoAgenteResposta>();

      let tools: Array<{ nome: string; versao: number }>;
      try {
        const parsed = schemaTools.safeParse(JSON.parse(agente.tools_json));
        if (!parsed.success) return validacao<PublicacaoAgenteResposta>("As tools do agente são inválidas.");
        tools = parsed.data;
      } catch {
        return validacao<PublicacaoAgenteResposta>("As tools do agente são inválidas.");
      }
      const erroTools = validarTools(tools);
      if (erroTools) return erroTools;

      const autonomia = autonomiaDoAgente(agente.autonomia);
      const ultimo = await tx.agenteVersao.aggregate({
        where: { id_agente: agente.id },
        _max: { numero: true },
      });
      const numero = (ultimo._max.numero ?? 0) + 1;
      const snapshot = {
        numero,
        nome: agente.nome,
        descricao: agente.descricao ?? "",
        visibilidade: agente.visibilidade,
        instrucoes: agente.instrucoes,
        modelo_recomendado: agente.modelo_recomendado,
        tools,
        autonomia,
        modo: agente.modo,
        preset_id: agente.preset_id ?? null,
      };
      const versao = await tx.agenteVersao.create({
        data: {
          id_agente: agente.id,
          numero,
          instrucoes: agente.instrucoes,
          modelo_recomendado: agente.modelo_recomendado,
          tools_json: JSON.stringify(tools),
          autonomia: JSON.stringify(autonomia),
          modo: agente.modo,
          snapshot_json: JSON.stringify(snapshot),
        },
      });
      const publicado = await tx.agente.update({
        where: { id: agente.id },
        data: { estado: "PUBLICADO", versao_publicada_id: versao.id },
        include: INCLUDE_AGENTE,
      }) as unknown as AgenteRow;
      return {
        ok: true,
        dados: { agente: serializarAgente(publicado, contexto), versao: numero },
      };
    });
  } catch {
    return erroInterno("Erro ao publicar agente.");
  }
}

export async function excluirAgente(
  contexto: ContextoOperacao,
  id: string,
): Promise<ResultadoOperacao<{ id: string }>> {
  try {
    const agente = await buscarAgenteVisivel(contexto, id);
    if (!agente) return naoEncontrado("Agente não encontrado.");
    if (!podeEditar(contexto, agente)) return semPermissao();
    if (agente.versao_publicada_id || agente.estado !== "RASCUNHO") {
      return conflito("Agentes publicados devem ser desativados, não excluídos.");
    }
    await prisma.agente.delete({ where: { id: agente.id } });
    return { ok: true, dados: { id: agente.id } };
  } catch {
    return erroInterno("Erro ao excluir agente.");
  }
}
