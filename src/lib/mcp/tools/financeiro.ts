import { z, type ZodType } from "zod";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import {
  esquemaAtualizarParcela,
  esquemaCancelarParcela,
  esquemaGerarParcelas,
  esquemaListarRecebimentos,
  esquemaPagarParcela,
  esquemaReabrirParcela,
  mensagemErroValidacao,
} from "@/lib/validacoes";
import {
  atualizarParcela,
  atualizarPlanoParcelas,
  cancelarParcela,
  consultarCarteiraRecebimentos,
  esquemaExcluirPlano,
  esquemaListarParcelas,
  excluirParcela,
  excluirPlanoParcelas,
  gerarPlanoParcelas,
  listarParcelas,
  pagarParcela,
  reabrirParcela,
  resumirRecebimentos,
} from "@/modules/financeiro/server";

const id = z.object({ id: z.string().uuid("Parcela invalida.").describe("UUID da parcela.") }).strict();

export const schemasFinanceiro = {
  crm_parcels_list: esquemaListarParcelas,
  crm_parcel_plan_generate: esquemaGerarParcelas,
  crm_parcel_plan_update: esquemaGerarParcelas,
  crm_parcel_plan_delete: esquemaExcluirPlano,
  crm_parcel_update: esquemaAtualizarParcela.extend(id.shape),
  crm_parcel_pay: esquemaPagarParcela.extend(id.shape),
  crm_parcel_cancel: esquemaCancelarParcela.extend(id.shape),
  crm_parcel_reopen: esquemaReabrirParcela.extend(id.shape),
  crm_parcel_delete: id.strict(),
  crm_receipts_summary: esquemaListarRecebimentos,
  crm_receipts_portfolio: esquemaListarRecebimentos,
};

type HandlerFinanceiro = (contexto: ContextoOperacao, args: unknown) => Promise<ResultadoOperacao<unknown>>;

function adaptar<Entrada, Saida>(
  schema: ZodType<Entrada>,
  casoDeUso: (contexto: ContextoOperacao, entrada: Entrada) => Promise<ResultadoOperacao<Saida>>,
): HandlerFinanceiro {
  return async (contexto, args) => {
    const validacao = schema.safeParse(args);
    if (!validacao.success) {
      return { ok: false, codigo: "VALIDACAO", erro: mensagemErroValidacao(validacao.error) };
    }
    return casoDeUso(contexto, validacao.data);
  };
}

export const handlersFinanceiro: Record<keyof typeof schemasFinanceiro, HandlerFinanceiro> = {
  crm_parcels_list: adaptar(schemasFinanceiro.crm_parcels_list, listarParcelas),
  crm_parcel_plan_generate: adaptar(schemasFinanceiro.crm_parcel_plan_generate, gerarPlanoParcelas),
  crm_parcel_plan_update: adaptar(schemasFinanceiro.crm_parcel_plan_update, atualizarPlanoParcelas),
  crm_parcel_plan_delete: adaptar(schemasFinanceiro.crm_parcel_plan_delete, excluirPlanoParcelas),
  crm_parcel_update: adaptar(schemasFinanceiro.crm_parcel_update, atualizarParcela),
  crm_parcel_pay: adaptar(schemasFinanceiro.crm_parcel_pay, pagarParcela),
  crm_parcel_cancel: adaptar(schemasFinanceiro.crm_parcel_cancel, cancelarParcela),
  crm_parcel_reopen: adaptar(schemasFinanceiro.crm_parcel_reopen, reabrirParcela),
  crm_parcel_delete: adaptar(schemasFinanceiro.crm_parcel_delete, excluirParcela),
  crm_receipts_summary: adaptar(schemasFinanceiro.crm_receipts_summary, resumirRecebimentos),
  crm_receipts_portfolio: adaptar(schemasFinanceiro.crm_receipts_portfolio, consultarCarteiraRecebimentos),
};
