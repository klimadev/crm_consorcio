import type { Prisma } from "@prisma/client";
import type { ContextoOperacao } from "@/lib/dominio";
import { hashArgumentosMcp } from "@/lib/mcp/aprovacao";
import { ErroPersistenciaMcp } from "@/lib/mcp/erros";

const TTL_IDEMPOTENCIA_MS = 24 * 60 * 60 * 1000;

function erroConflitoUnico(erro: unknown) {
  if (!erro || typeof erro !== "object" || !("code" in erro)) return false;
  return erro.code === "P2002";
}

/** Deve executar dentro da mesma transação da mutação e da auditoria final. */
export async function executarComIdempotenciaMcp<T>(
  tx: Prisma.TransactionClient,
  contexto: ContextoOperacao,
  entrada: {
    chave: string;
    operacao: unknown;
    agora?: Date;
    ttlMs?: number;
  },
  mutacao: () => Promise<T>,
): Promise<{ resultado: T; idempotente: boolean }> {
  if (!contexto.id_chave_api) {
    throw new ErroPersistenciaMcp(403, "SEM_PERMISSAO", "API key é obrigatória.");
  }
  const agora = entrada.agora ?? new Date();
  const hashOperacao = hashArgumentosMcp(entrada.operacao);
  const where = {
    id_chave_api_chave: { id_chave_api: contexto.id_chave_api, chave: entrada.chave },
  };
  let registroId: string | null = null;
  for (let tentativa = 0; tentativa < 3; tentativa += 1) {
    const existente = await tx.idempotenciaMcp.findUnique({ where });
    if (existente?.expira_em.getTime() <= agora.getTime()) {
      await tx.idempotenciaMcp.deleteMany({
        where: { id: existente.id, expira_em: { lte: agora } },
      });
      continue;
    }
    if (existente) {
      if (existente.hash_operacao !== hashOperacao) {
        throw new ErroPersistenciaMcp(409, "IDEMPOTENCIA_CONFLITO", "Chave já usada com outra operação.");
      }
      if (existente.status === "CONCLUIDA" && existente.resultado_json !== null) {
        const resultado = JSON.parse(existente.resultado_json) as T;
        return { resultado, idempotente: true };
      }
      throw new ErroPersistenciaMcp(409, "OPERACAO_EM_ANDAMENTO", "Operação ainda não concluída.");
    }

    try {
      const registro = await tx.idempotenciaMcp.create({
        data: {
          id_empresa: contexto.id_empresa,
          id_chave_api: contexto.id_chave_api,
          chave: entrada.chave,
          hash_operacao: hashOperacao,
          status: "PROCESSANDO",
          correlation_id: contexto.correlation_id,
          expira_em: new Date(agora.getTime() + (entrada.ttlMs ?? TTL_IDEMPOTENCIA_MS)),
        },
        select: { id: true },
      });
      registroId = registro.id;
      break;
    } catch (erro) {
      if (!erroConflitoUnico(erro) || tentativa === 1) throw erro;
    }
  }
  if (!registroId) {
    throw new ErroPersistenciaMcp(409, "OPERACAO_EM_ANDAMENTO", "Operação ainda não concluída.");
  }
  const resultado = await mutacao();
  if (resultado && typeof resultado === "object" && "ok" in resultado && resultado.ok === false) {
    return { resultado, idempotente: false };
  }
  const serializado = JSON.stringify(resultado);
  if (serializado === undefined) {
    throw new TypeError("Resultado idempotente deve ser serializável em JSON.");
  }
  await tx.idempotenciaMcp.update({
    where: { id: registroId },
    data: {
      status: "CONCLUIDA",
      resultado_json: serializado,
      concluida_em: agora,
    },
  });
  return { resultado, idempotente: false };
}
