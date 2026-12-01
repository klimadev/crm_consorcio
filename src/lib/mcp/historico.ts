import type { ContextoOperacao } from "@/lib/dominio";
import { prisma } from "@/lib/prisma";
import { ErroPersistenciaMcp } from "@/lib/mcp/erros";

export type FiltroHistoricoMcp = {
  escopo?: "empresa";
  agenteId?: string;
  tool?: string;
  resultado?: string;
  de?: Date;
  ate?: Date;
  pagina?: number;
  porPagina?: number;
};

export async function listarHistoricoMcp(
  contexto: ContextoOperacao,
  filtro: FiltroHistoricoMcp = {},
) {
  if (filtro.escopo === "empresa" && contexto.perfil !== "EMPRESA") {
    throw new ErroPersistenciaMcp(403, "SEM_PERMISSAO", "Sem permissão.");
  }
  const pagina = Math.max(1, Math.floor(filtro.pagina ?? 1));
  const porPagina = Math.min(100, Math.max(1, Math.floor(filtro.porPagina ?? 20)));
  const where = {
    id_empresa: contexto.id_empresa,
    ...(filtro.escopo === "empresa"
      ? {}
      : { id_titular: contexto.id_titular, tipo_titular: contexto.tipo_titular }),
    ...(filtro.agenteId ? { id_agente: filtro.agenteId } : {}),
    ...(filtro.tool ? { tool: filtro.tool } : {}),
    ...(filtro.resultado ? { resultado: filtro.resultado } : {}),
    ...(filtro.de || filtro.ate
      ? { criado_em: { ...(filtro.de ? { gte: filtro.de } : {}), ...(filtro.ate ? { lte: filtro.ate } : {}) } }
      : {}),
  };
  const [eventos, total] = await Promise.all([
    prisma.auditoriaMcp.findMany({
      where,
      orderBy: [{ criado_em: "desc" }, { id: "desc" }],
      skip: (pagina - 1) * porPagina,
      take: porPagina,
    }),
    prisma.auditoriaMcp.count({ where }),
  ]);
  return {
    eventos: eventos.map((evento) => ({
      ...evento,
      recurso: evento.id_recurso ?? evento.tipo_recurso,
      dry_run: evento.dry_run,
    })),
    paginacao: {
      pagina,
      por_pagina: porPagina,
      total,
      total_paginas: Math.ceil(total / porPagina),
    },
  };
}
