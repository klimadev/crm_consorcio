import type { PrismaClient } from "@prisma/client";
import type { FiltrosRecebimentos } from "@/lib/api/recebimentos";
import { correspondeBusca, normalizarTextoParaBusca } from "@/lib/busca";
import { inicioDoDiaSaoPaulo, mesReferenciaDe } from "@/lib/financeiro/cobranca";

// Busca parcelas elegíveis para cobrança (P2–P12, abertas) com os dados do lead
// em uma única consulta (sem N+1), selecionando apenas os campos necessários.
// Sem recorte de vencimento no SQL: a data restringe apenas as visualizações
// (mes_referencia/aging), nunca o conjunto global do plano, para que a
// inadimplência conte TODAS as vencidas P2–P12 do cliente.
// Busca textual sem acento/caixa: resolve os ids de leads que casam via
// normalizarTextoParaBusca/correspondeBusca (@/lib/busca), escopado por empresa,
// e filtra por id_lead in [...]. Nada casou -> conjunto vazio sem `in: []`.
export async function buscarParcelasCobranca(
  prisma: PrismaClient,
  idEmpresa: string,
  filtros: FiltrosRecebimentos,
) {
  const leadWhere: Record<string, unknown> = {};
  if (filtros.id_funcionario) leadWhere.id_funcionario = filtros.id_funcionario;
  if (filtros.id_pdv) leadWhere.funcionario = { id_pdv: filtros.id_pdv };

  let idsLeadsPorBusca: string[] | null = null;
  if (filtros.busca?.trim()) {
    const termo = normalizarTextoParaBusca(filtros.busca);
    if (!termo) {
      idsLeadsPorBusca = [];
    } else {
      const leads = await prisma.lead.findMany({
        where: { id_empresa: idEmpresa },
        select: {
          id: true,
          nome: true,
          telefone: true,
          funcionario: { select: { nome: true, pdv: { select: { nome: true } } } },
        },
      });
      idsLeadsPorBusca = leads
        .filter(
          (lead) =>
            correspondeBusca(lead.nome, termo) ||
            correspondeBusca(lead.telefone, termo) ||
            correspondeBusca(lead.funcionario?.nome, termo) ||
            correspondeBusca(lead.funcionario?.pdv?.nome, termo),
        )
        .map((lead) => lead.id);
    }
  }

  const parcelas = await prisma.parcela.findMany({
    where: {
      id_empresa: idEmpresa,
      data_pagamento: null,
      status: { notIn: ["PAGA", "CANCELADA", "ABORTADA"] },
      numero_parcela: filtros.numero_parcela
        ? filtros.numero_parcela
        : { gte: 2, lte: 12 },
      ...(idsLeadsPorBusca !== null
        ? idsLeadsPorBusca.length > 0
          ? { id_lead: { in: idsLeadsPorBusca } }
          : { id: { in: [] } }
        : {}),
      ...(Object.keys(leadWhere).length > 0 ? { lead: leadWhere } : {}),
    },
    select: {
      id: true,
      id_lead: true,
      numero_parcela: true,
      quantidade_total: true,
      data_vencimento: true,
      data_pagamento: true,
      status: true,
      lead: { select: { id: true, nome: true, telefone: true } },
    },
    orderBy: { data_vencimento: "asc" },
  });

  return parcelas.map((p) => ({
    id_parcela: p.id,
    id_lead: p.id_lead,
    nome: p.lead?.nome ?? "",
    telefone: p.lead?.telefone ?? "",
    numero_parcela: p.numero_parcela,
    quantidade_total: p.quantidade_total,
    data_vencimento: p.data_vencimento,
    data_pagamento: p.data_pagamento,
    status: p.status,
  }));
}

// Mes de referência "atual" e "anterior" em YYYY-MM (America/Sao_Paulo),
// usados para qualificação de inadimplência.
export function competencias(hoje: Date): { atual: string; anterior: string } {
  const hojeDia = inicioDoDiaSaoPaulo(hoje);
  const atual = mesReferenciaDe(hojeDia);
  const anteriorMes = new Date(hojeDia.getFullYear(), hojeDia.getMonth() - 1, 1);
  const anterior = mesReferenciaDe(anteriorMes);
  return { atual, anterior };
}
