import type { Prisma, PrismaClient } from "@prisma/client";
import type { CategoriaEfeito, ContextoOperacao } from "@/lib/dominio";
import { executarComTransacaoPrisma, prisma } from "@/lib/prisma";

const REDACTED = "[REDACTED]";
const CHAVE_SENSIVEL = /(?:^|_)(authorization|bearer|token|segredo|secret|senha|password|api_key|hash(?:_segredo)?|pepper|body|payload|prompt|telefone|documento|cpf|cnpj|observacoes?|observacao_cobranca|resposta)(?:$|_)/i;

export function redigirTextoSensivel(valor: string) {
  return valor
    .replace(/\bBearer\s+[A-Za-z0-9_.=-]+/gi, REDACTED)
    .replace(/mcp_[a-f0-9]{12}_[A-Za-z0-9_-]+/g, REDACTED)
    .replace(/\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g, REDACTED)
    .replace(/\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g, REDACTED)
    .replace(/(?<!\d)(?:\+?55\s?)?\(?\d{2}\)?\s?9?\d{4}-?\d{4}(?!\d)/g, REDACTED);
}

export function redigirDadosSensiveis<T>(valor: T): T {
  if (typeof valor === "string") return redigirTextoSensivel(valor) as T;
  if (Array.isArray(valor)) {
    return valor.map((item) => redigirDadosSensiveis(item)) as T;
  }
  if (valor && typeof valor === "object" && !(valor instanceof Date)) {
    return Object.fromEntries(
      Object.entries(valor).map(([chave, item]) => [
        chave,
        CHAVE_SENSIVEL.test(chave.replace(/([a-z0-9])([A-Z])/g, "$1_$2"))
          ? REDACTED
          : redigirDadosSensiveis(item),
      ]),
    ) as T;
  }
  return valor;
}

export type DadosAuditoriaMcp = {
  tool: string;
  versaoTool: number;
  metodo: string;
  categoria: CategoriaEfeito;
  idAgenteVersao?: string | null;
  tipoRecurso?: string | null;
  idRecurso?: string | null;
  decisao: string;
  resultado?: string;
  codigoErro?: string | null;
  resumo?: unknown;
  dryRun?: boolean;
  iniciadoEm?: Date;
  finalizadoEm?: Date | null;
};

function dadosPersistidos(contexto: ContextoOperacao, dados: DadosAuditoriaMcp) {
  const iniciadoEm = dados.iniciadoEm ?? new Date();
  return {
    id_empresa: contexto.id_empresa,
    id_chave_api: contexto.id_chave_api,
    id_titular: contexto.id_titular,
    tipo_titular: contexto.tipo_titular,
    perfil: contexto.perfil,
    id_pdv: contexto.id_pdv,
    id_agente: contexto.id_agente,
    id_agente_versao: dados.idAgenteVersao ?? null,
    tool: dados.tool,
    versao_tool: dados.versaoTool,
    metodo: dados.metodo,
    categoria: dados.categoria,
    tipo_recurso: dados.tipoRecurso ?? null,
    id_recurso: dados.idRecurso ?? null,
    correlation_id: contexto.correlation_id,
    decisao: dados.decisao,
    resultado: dados.resultado ?? "SUCESSO",
    codigo_erro: dados.codigoErro ?? null,
    resumo_json:
      dados.resumo === undefined
        ? null
        : JSON.stringify(redigirDadosSensiveis(dados.resumo)),
    dry_run: dados.dryRun ?? false,
    iniciado_em: iniciadoEm,
    finalizado_em: dados.finalizadoEm === undefined ? new Date() : dados.finalizadoEm,
    duracao_ms:
      dados.finalizadoEm === null
        ? null
        : Math.max(0, (dados.finalizadoEm ?? new Date()).getTime() - iniciadoEm.getTime()),
  };
}

export async function registrarAuditoriaMcp(
  contexto: ContextoOperacao,
  dados: DadosAuditoriaMcp,
  client: PrismaClient = prisma,
) {
  return client.auditoriaMcp.create({ data: dadosPersistidos(contexto, dados) });
}

class RollbackMutacao {
  constructor(readonly resultado: unknown, readonly falha: boolean) {}
}

function resultadoComErro(resultado: unknown): resultado is { ok: false; codigo: string } {
  return Boolean(resultado && typeof resultado === "object" && "ok" in resultado &&
    resultado.ok === false && "codigo" in resultado && typeof resultado.codigo === "string");
}

/** A criação e a finalização participam da transação: falha na auditoria reverte a mutação. */
export async function executarMutacaoAuditada<T>(
  contexto: ContextoOperacao,
  dados: DadosAuditoriaMcp,
  mutacao: (tx: Prisma.TransactionClient) => Promise<T>,
  options?: { agora?: () => [Date, Date]; dryRun?: boolean },
): Promise<T> {
  const [inicio, fim] = options?.agora?.() ?? [new Date(), new Date()];
  const registrarFinal = async (resultado: string, codigoErro: string) => {
    await registrarAuditoriaMcp(contexto, {
      ...dados,
      resultado,
      codigoErro,
      iniciadoEm: inicio,
      finalizadoEm: fim,
    }).catch(() => undefined);
  };

  try {
    return await prisma.$transaction((tx) => executarComTransacaoPrisma(tx, async () => {
      const auditoria = await tx.auditoriaMcp.create({
        data: dadosPersistidos(contexto, {
          ...dados,
          resultado: "INICIADA",
          iniciadoEm: inicio,
          finalizadoEm: null,
        }),
        select: { id: true },
      });
      const resultado = await mutacao(tx);
      if (resultadoComErro(resultado)) throw new RollbackMutacao(resultado, true);
      await tx.auditoriaMcp.update({
        where: { id: auditoria.id },
        data: {
          resultado: dados.resultado ?? "SUCESSO",
          ...(dados.codigoErro ? { codigo_erro: dados.codigoErro } : {}),
          finalizado_em: fim,
          duracao_ms: Math.max(0, fim.getTime() - inicio.getTime()),
        },
      });
      if (options?.dryRun) throw new RollbackMutacao(resultado, false);
      return resultado;
    }));
  } catch (erro) {
    if (erro instanceof RollbackMutacao) {
      if (erro.falha && resultadoComErro(erro.resultado)) {
        await registrarFinal(
          erro.resultado.codigo === "ERRO_INTERNO" ? "ERRO" : "NEGADA",
          erro.resultado.codigo,
        );
      }
      return erro.resultado as T;
    }
    const codigo = erro && typeof erro === "object" && "codigo" in erro &&
      typeof erro.codigo === "string" ? erro.codigo : "ERRO_INTERNO";
    await registrarFinal("ERRO", codigo);
    throw erro;
  }
}

async function limparLote(
  model: {
    findMany: (args: object) => Promise<Array<{ id: string }>>;
    deleteMany: (args: object) => Promise<{ count: number }>;
  },
  campo: "criado_em" | "expira_em",
  corte: Date,
) {
  const registros = await model.findMany({
    where: { [campo]: { lt: corte } },
    select: { id: true },
    orderBy: { [campo]: "asc" },
    take: 1000,
  });
  if (registros.length === 0) return 0;
  const removidos = await model.deleteMany({ where: { id: { in: registros.map(({ id }) => id) } } });
  return removidos.count;
}

/** Um lote por modelo e por execução; agendamento diário chama novamente se houver backlog. */
export async function limparRetencaoMcp(options?: { agora?: Date }) {
  const agora = options?.agora ?? new Date();
  const corte = new Date(agora.getTime() - 365 * 24 * 60 * 60 * 1000);
  const [auditoria, aprovacoes, idempotencias, rateLimits] = await Promise.all([
    limparLote(prisma.auditoriaMcp, "criado_em", corte),
    limparLote(prisma.solicitacaoAprovacao, "criado_em", corte),
    limparLote(prisma.idempotenciaMcp, "criado_em", corte),
    limparLote(prisma.rateLimitMcp, "expira_em", agora),
  ]);
  return { auditoria, aprovacoes, idempotencias, rateLimits };
}
