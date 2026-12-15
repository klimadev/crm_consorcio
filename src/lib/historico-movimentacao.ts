import type { Prisma } from "@prisma/client";

/**
 * Registro append-only de movimentações (lead/parcela) para leitura histórica.
 * Deve ser chamado dentro da mesma transação da mutação quando houver tx.
 * Falha silenciosa é aceitável aqui: histórico nunca derruba a operação de negócio.
 */
export type RegistrarHistoricoParams = {
  idEmpresa: string;
  idLead?: string | null;
  idParcela?: string | null;
  tipo: string;
  de?: string | null;
  para?: string | null;
  idUsuario?: string | null;
  origem?: string;
  detalhe?: string | null;
};

type ClienteHistorico = {
  historicoMovimentacao: { create: (args: { data: Record<string, unknown> }) => Promise<unknown> };
};

export async function registrarHistoricoMovimentacao(
  cliente: ClienteHistorico,
  params: RegistrarHistoricoParams,
): Promise<void> {
  try {
    await cliente.historicoMovimentacao.create({
      data: {
        id_empresa: params.idEmpresa,
        id_lead: params.idLead ?? null,
        id_parcela: params.idParcela ?? null,
        tipo: params.tipo,
        de: params.de ?? null,
        para: params.para ?? null,
        id_usuario: params.idUsuario ?? null,
        origem: params.origem ?? "WEB",
        detalhe: params.detalhe ?? null,
      },
    });
  } catch {
    // Histórico é telemetria: nunca bloqueia a mutação principal.
  }
}

export type { Prisma as _PrismaHistorico };
