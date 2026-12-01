import { AsyncLocalStorage } from "node:async_hooks";
import { Prisma, PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };
const transacaoAtual = new AsyncLocalStorage<Prisma.TransactionClient>();

const isEdgeRuntime = process.env.NEXT_RUNTIME === "edge";

function isSqlite() {
  return (process.env.DATABASE_URL ?? "").includes("file:");
}

const clientePrisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: ["error"],
    transactionOptions: {
      timeout: 30000,
    },
  });

/**
 * Mantém os handlers de domínio no client da transação ativa, inclusive os
 * que abrem transações aninhadas. Fora desse escopo, usa o client normal.
 */
export const prisma = new Proxy(clientePrisma, {
  get(_cliente, propriedade) {
    const transacao = transacaoAtual.getStore();
    if (!transacao) {
      const valor = Reflect.get(clientePrisma, propriedade, clientePrisma) as unknown;
      return typeof valor === "function" ? valor.bind(clientePrisma) : valor;
    }
    if (propriedade === "$transaction") {
      return (operacao: unknown) => typeof operacao === "function"
        ? operacao(transacao)
        : Promise.all(operacao as unknown[]);
    }
    const valor = Reflect.get(transacao, propriedade, transacao) as unknown;
    return typeof valor === "function" ? valor.bind(transacao) : valor;
  },
}) as PrismaClient;

export function executarComTransacaoPrisma<T>(
  transacao: Prisma.TransactionClient,
  operacao: () => Promise<T>,
): Promise<T> {
  return transacaoAtual.run(transacao, operacao);
}

/** Executa o domínio de verdade e aborta a transação somente após obter o resultado. */
export async function executarEmDryRunPrisma<T>(operacao: () => Promise<T>): Promise<T> {
  if (transacaoAtual.getStore()) return operacao();

  const rollback = Symbol("DRY_RUN_ROLLBACK");
  let resultado!: T;
  try {
    await clientePrisma.$transaction(async (transacao) => {
      resultado = await transacaoAtual.run(transacao, operacao);
      throw rollback;
    });
  } catch (erro) {
    if (erro === rollback) return resultado;
    throw erro;
  }
  throw new Error("Transação dry-run terminou sem rollback explícito.");
}

let sqliteOptimizationsPromise: Promise<void> | undefined;

/**
 * Garante que o diretorio do arquivo SQLite exista antes de qualquer abertura.
 * No-op neste modulo: o diretorio `prisma/` ja existe no repositorio e o
 * Erro 14 (SQLITE_CANTOPEN) eh contecao de arquivo no Windows, nao falta de
 * diretorio. Mantido como ponto de expansao segura para o Edge Runtime.
 */
export function garantirDiretorioSqlite(_url: string): undefined {
  return undefined;
}

/**
 * Aplica uma PRAGMA de otimizacao sem derrubar a aplicacao.
 * Falha e engolida silenciosamente: consultas comuns continuam funcionando.
 */
async function aplicarPragma(prismaClient: PrismaClient, sql: string): Promise<void> {
  try {
    await prismaClient.$queryRawUnsafe(sql);
  } catch {
    // otimizacao nao critica: falha silenciosa
  }
}

/**
 * Aplica as PRAGMAs de otimizacao SQLite.
 * busy_timeout vai primeiro para reduzir contecao; demais PRAGMAs sao tentadas
 * individualmente e uma falha nao impede as outras. Nunca lancar.
 */
export async function aplicarOtimizacoesSqlite(
  prismaClient: PrismaClient = prisma
): Promise<void> {
  if (!isSqlite() || isEdgeRuntime) {
    return;
  }

  const pragmas = [
    "PRAGMA busy_timeout = 15000",
    "PRAGMA journal_mode = WAL",
    "PRAGMA synchronous = NORMAL",
    "PRAGMA temp_store = MEMORY",
    "PRAGMA foreign_keys = ON",
  ];

  await Promise.all(pragmas.map((sql) => aplicarPragma(prismaClient, sql)));
}

/**
 * Single-flight da inicializacao SQLite.
 * Sempre resolve (mesmo em falha): nao envenena importacoes subsequentes.
 */
export function ensureSqliteOptimizations(): Promise<void> {
  if (!isSqlite() || isEdgeRuntime) {
    return Promise.resolve();
  }

  if (!sqliteOptimizationsPromise) {
    sqliteOptimizationsPromise = aplicarOtimizacoesSqlite().then(
      () => undefined,
      () => undefined
    );
  }

  return sqliteOptimizationsPromise;
}

/**
 * Reseta o single-flight apenas para testes de unidade.
 */
export function resetarEstadoSqliteParaTestes(): void {
  sqliteOptimizationsPromise = undefined;
}

/**
 * Inicializacao de nivel de modulo nunca derruba a aplicacao,
 * mesmo com banco bloqueado (SQLITE_CANTOPEN / codigo 14).
 */
if (!isEdgeRuntime) {
  try {
    void ensureSqliteOptimizations();
  } catch {
    // nao lancar no carregamento do modulo
  }
}

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = clientePrisma;
}
