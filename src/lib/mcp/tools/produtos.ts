import { produtosOperacoes, schemaAtualizarProduto, schemaCriarProduto, schemaIdProduto, schemaListarProdutos } from "@/modules/produtos/server/operacoes";

export const schemasProdutos = {
  crm_products_list: schemaListarProdutos.describe("Esta tool não aceita parâmetros."),
  crm_product_get: schemaIdProduto,
  crm_product_create: schemaCriarProduto,
  crm_product_update: schemaAtualizarProduto,
};

export const handlersProdutos = {
  crm_products_list: produtosOperacoes.listar.executar,
  crm_product_get: produtosOperacoes.obter.executar,
  crm_product_create: produtosOperacoes.criar.executar,
  crm_product_update: produtosOperacoes.atualizar.executar,
};
