import type { CategoriaEfeito } from "@/lib/dominio";
import { prisma } from "@/lib/prisma";

const JANELA_MS = 60_000;
const LIMITES = { read: 120, write: 30 } as const;

export type ResultadoRateLimit = {
  permitido: boolean;
  limite: number;
  restante: number;
  reiniciaEm: Date;
  retryAfterSegundos: number;
};

function erroConflitoUnico(erro: unknown) {
  if (!erro || typeof erro !== "object" || !("code" in erro)) return false;
  return erro.code === "P2002";
}

export async function consumirRateLimitMcp(entrada: {
  idChaveApi: string;
  categoria: CategoriaEfeito;
  agora?: Date;
  limites?: { read?: number; write?: number };
}): Promise<ResultadoRateLimit> {
  const agora = entrada.agora ?? new Date();
  const classe = entrada.categoria === "read" ? "read" : "write";
  const limite = entrada.limites?.[classe] ?? LIMITES[classe];
  const inicioMs = Math.floor(agora.getTime() / JANELA_MS) * JANELA_MS;
  const janelaInicio = new Date(inicioMs);
  const expiraEm = new Date(inicioMs + JANELA_MS);
  const retryAfterSegundos = Math.max(1, Math.ceil((expiraEm.getTime() - agora.getTime()) / 1000));

  for (let tentativa = 0; tentativa < 2; tentativa += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const where = {
          id_chave_api_classe_janela_inicio: {
            id_chave_api: entrada.idChaveApi,
            classe,
            janela_inicio: janelaInicio,
          },
        };
        const existente = await tx.rateLimitMcp.findUnique({ where });
        if (!existente) {
          await tx.rateLimitMcp.create({
            data: {
              id_chave_api: entrada.idChaveApi,
              classe,
              janela_inicio: janelaInicio,
              quantidade: 1,
              expira_em: expiraEm,
            },
          });
          return {
            permitido: true,
            limite,
            restante: Math.max(0, limite - 1),
            reiniciaEm: expiraEm,
            retryAfterSegundos: 0,
          };
        }

        const atualizado = await tx.rateLimitMcp.updateMany({
          where: { id: existente.id, quantidade: { lt: limite } },
          data: { quantidade: { increment: 1 } },
        });
        const permitido = atualizado.count === 1;
        return {
          permitido,
          limite,
          restante: permitido ? Math.max(0, limite - existente.quantidade - 1) : 0,
          reiniciaEm: existente.expira_em,
          retryAfterSegundos: permitido ? 0 : retryAfterSegundos,
        };
      });
    } catch (erro) {
      if (!erroConflitoUnico(erro) || tentativa === 1) throw erro;
    }
  }
  throw new Error("Rate limit não resolveu a janela persistida.");
}
