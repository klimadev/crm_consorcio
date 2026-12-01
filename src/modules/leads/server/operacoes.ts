import type { CasoDeUso, ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import { listarEstagios, listarLeads, obterLead, sincronizarLeads } from "./consultas";
import { aprovarLead, atualizarLead, criarLead, excluirLead } from "./mutacoes";
import { moverLead } from "./movimento";
import { redistribuirLeads } from "./redistribuicao";
import { cancelarTransferencia, criarTransferencia, responderTransferencia } from "./transferencias";
import { anexarProdutoLead, atualizarProdutoLead, listarProdutosLead, removerProdutoLead } from "./produtos";

export const leadsOperacoes = {
  listar: listarLeads,
  obter: obterLead,
  sincronizar: sincronizarLeads,
  listarEstagios,
  criar: criarLead,
  atualizar: atualizarLead,
  mover: moverLead,
  aprovar: aprovarLead,
  excluir: excluirLead,
  criarTransferencia,
  responderTransferencia,
  cancelarTransferencia,
  redistribuir: redistribuirLeads,
  listarProdutos: listarProdutosLead,
  anexarProduto: anexarProdutoLead,
  atualizarProduto: atualizarProdutoLead,
  removerProduto: removerProdutoLead,
};

export type EventoAuditoriaLeads = {
  operacao: keyof typeof leadsOperacoes;
  contexto: ContextoOperacao;
  resultado: "SUCESSO" | "ERRO";
  codigo?: string;
};

export async function executarComAuditoriaLeads<T>(
  operacao: CasoDeUso<unknown, T>,
  contexto: ContextoOperacao,
  entrada: unknown,
  nome: keyof typeof leadsOperacoes,
  auditar: (evento: EventoAuditoriaLeads) => Promise<void>,
): Promise<ResultadoOperacao<T>> {
  const resultado = await operacao.executar(contexto, entrada);
  await auditar({
    operacao: nome,
    contexto,
    resultado: resultado.ok ? "SUCESSO" : "ERRO",
    ...(!resultado.ok ? { codigo: resultado.codigo } : {}),
  });
  return resultado;
}
