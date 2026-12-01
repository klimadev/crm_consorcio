import { createHash } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type { ContextoOperacao } from "@/lib/dominio";
import { prisma } from "@/lib/prisma";
import { ErroPersistenciaMcp } from "@/lib/mcp/erros";

const TTL_APROVACAO_MS = 15 * 60 * 1000;

function erroConflitoUnico(erro: unknown) {
  if (!erro || typeof erro !== "object" || !("code" in erro)) return false;
  return erro.code === "P2002";
}

export function canonicalizarJson(valor: unknown): string {
  if (valor === null || typeof valor === "boolean" || typeof valor === "string") {
    return JSON.stringify(valor);
  }
  if (typeof valor === "number") {
    if (!Number.isFinite(valor)) throw new TypeError("JSON canônico exige números finitos.");
    return JSON.stringify(valor);
  }
  if (Array.isArray(valor)) {
    return `[${valor.map((item) => canonicalizarJson(item)).join(",")}]`;
  }
  if (valor && typeof valor === "object") {
    const entries = Object.entries(valor)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([chave, item]) => `${JSON.stringify(chave)}:${canonicalizarJson(item)}`).join(",")}}`;
  }
  throw new TypeError("Argumentos devem ser valores JSON.");
}

export function hashArgumentosMcp(argumentos: unknown) {
  return createHash("sha256").update(canonicalizarJson(argumentos)).digest("hex");
}

export type DadosAprovacaoMcp = {
  idAgenteVersao: string;
  tool: string;
  versaoTool: number;
  tipoRecurso: string | null;
  idRecurso: string | null;
  chaveIdempotencia: string;
  argumentos: unknown;
  resumoRedigido: string;
};

function exigirVinculos(contexto: ContextoOperacao) {
  if (!contexto.id_chave_api || !contexto.id_agente) {
    throw new ErroPersistenciaMcp(403, "SEM_PERMISSAO", "Key e agente são obrigatórios.");
  }
  return { idChaveApi: contexto.id_chave_api, idAgente: contexto.id_agente };
}

function dadosVinculados(contexto: ContextoOperacao, entrada: DadosAprovacaoMcp) {
  const { idChaveApi, idAgente } = exigirVinculos(contexto);
  return {
    id_empresa: contexto.id_empresa,
    id_chave_api: idChaveApi,
    id_titular: contexto.id_titular,
    tipo_titular: contexto.tipo_titular,
    id_agente: idAgente,
    id_agente_versao: entrada.idAgenteVersao,
    tool: entrada.tool,
    versao_tool: entrada.versaoTool,
    tipo_recurso: entrada.tipoRecurso,
    id_recurso: entrada.idRecurso,
    chave_idempotencia: entrada.chaveIdempotencia,
    hash_argumentos: hashArgumentosMcp(entrada.argumentos),
  };
}

function mesmaOperacao(
  solicitacao: Record<string, unknown>,
  vinculos: Record<string, unknown>,
) {
  return Object.entries(vinculos).every(([chave, valor]) => solicitacao[chave] === valor);
}

export async function solicitarAprovacaoMcp(
  contexto: ContextoOperacao,
  entrada: DadosAprovacaoMcp,
  options?: { agora?: Date },
) {
  const agora = options?.agora ?? new Date();
  const vinculos = dadosVinculados(contexto, entrada);
  const where = {
    id_chave_api_chave_idempotencia: {
      id_chave_api: vinculos.id_chave_api,
      chave_idempotencia: entrada.chaveIdempotencia,
    },
  };
  for (let tentativa = 0; tentativa < 2; tentativa += 1) {
    const existente = await prisma.solicitacaoAprovacao.findUnique({ where });
    if (existente) {
      if (!mesmaOperacao(existente, vinculos) || existente.expira_em.getTime() <= agora.getTime()) {
        throw new ErroPersistenciaMcp(409, "APROVACAO_INVALIDA", "Solicitação incompatível ou expirada.");
      }
      if (!["PENDENTE", "APROVADA"].includes(existente.status)) {
        throw new ErroPersistenciaMcp(409, "APROVACAO_INVALIDA", "Solicitação já finalizada.");
      }
      return existente;
    }
    try {
      return await prisma.solicitacaoAprovacao.create({
        data: {
          ...vinculos,
          resumo_redigido: entrada.resumoRedigido,
          status: "PENDENTE",
          correlation_id: contexto.correlation_id,
          expira_em: new Date(agora.getTime() + TTL_APROVACAO_MS),
          consumida_em: null,
        },
      });
    } catch (erro) {
      if (!erroConflitoUnico(erro) || tentativa === 1) throw erro;
    }
  }
  throw new ErroPersistenciaMcp(409, "APROVACAO_INVALIDA", "Não foi possível resolver a solicitação.");
}

export async function decidirSolicitacaoAprovacao(
  contexto: ContextoOperacao,
  id: string,
  acao: "APROVAR" | "REJEITAR",
  options?: { agora?: Date },
) {
  const agora = options?.agora ?? new Date();
  const solicitacao = await prisma.solicitacaoAprovacao.findFirst({
    where: {
      id,
      id_empresa: contexto.id_empresa,
      id_titular: contexto.id_titular,
      tipo_titular: contexto.tipo_titular,
    },
  });
  if (!solicitacao) {
    throw new ErroPersistenciaMcp(404, "NAO_ENCONTRADO", "Recurso não encontrado.");
  }
  if (solicitacao.status !== "PENDENTE" || solicitacao.expira_em.getTime() <= agora.getTime()) {
    throw new ErroPersistenciaMcp(409, "APROVACAO_INVALIDA", "Solicitação não está pendente.");
  }
  const status = acao === "APROVAR" ? "APROVADA" : "REVOGADA";
  const decidida = await prisma.solicitacaoAprovacao.updateMany({
    where: { id, status: "PENDENTE" },
    data: {
      status,
      decidida_em: agora,
      decidida_por_id: contexto.id_titular,
      decidida_por_tipo: contexto.tipo_titular,
    },
  });
  if (decidida.count !== 1) {
    throw new ErroPersistenciaMcp(409, "APROVACAO_INVALIDA", "Solicitação já decidida.");
  }
  return { id, status };
}

export async function consumirAprovacaoMcp(
  tx: Prisma.TransactionClient,
  contexto: ContextoOperacao,
  entrada: DadosAprovacaoMcp & { aprovacaoId: string; agora?: Date },
) {
  const agora = entrada.agora ?? new Date();
  const vinculos = dadosVinculados(contexto, entrada);
  const solicitacao = await tx.solicitacaoAprovacao.findFirst({
    where: { id: entrada.aprovacaoId, ...vinculos },
  });
  if (
    !solicitacao ||
    solicitacao.status !== "APROVADA" ||
    solicitacao.consumida_em !== null ||
    solicitacao.expira_em.getTime() <= agora.getTime()
  ) {
    throw new ErroPersistenciaMcp(409, "APROVACAO_INVALIDA", "Aprovação inválida para esta operação.");
  }
  const consumida = await tx.solicitacaoAprovacao.updateMany({
    where: {
      id: solicitacao.id,
      status: "APROVADA",
      consumida_em: null,
      expira_em: { gt: agora },
    },
    data: { status: "CONSUMIDA", consumida_em: agora },
  });
  if (consumida.count !== 1) {
    throw new ErroPersistenciaMcp(409, "APROVACAO_INVALIDA", "Aprovação já consumida ou expirada.");
  }
  return solicitacao;
}
