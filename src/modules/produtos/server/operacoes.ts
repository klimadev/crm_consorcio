import { z } from "zod";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import { prisma } from "@/lib/prisma";
import { esquemaAtualizarProduto, esquemaCriarProduto, mensagemErroValidacao } from "@/lib/validacoes";
import { naoEncontrado, semPermissao, validacao } from "@/lib/resultado-operacao";
import { esquemaPaginacaoMcp, metadadosPaginacao, paginacaoSolicitada, parametrosPaginacao } from "@/lib/mcp/paginacao";

export const schemaListarProdutos = z.object({
  pagina: esquemaPaginacaoMcp.shape.pagina.optional(),
  limite: esquemaPaginacaoMcp.shape.limite.optional(),
}).strict();
export const schemaIdProduto = z.object({ id: z.string().min(1, "Produto invalido.").describe("UUID do produto.") }).strict();
export const schemaCriarProduto = esquemaCriarProduto;
export const schemaAtualizarProduto = esquemaAtualizarProduto.extend(schemaIdProduto.shape);

function gerarSlugProduto(nome: string) {
  return nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
}

async function gerarSlugDisponivel(idEmpresa: string, nome: string) {
  const base = gerarSlugProduto(nome) || "produto";
  for (let tentativa = 0; tentativa < 100; tentativa += 1) {
    const slug = tentativa === 0 ? base : `${base}-${tentativa + 1}`;
    const existente = await prisma.produto.findFirst({ where: { id_empresa: idEmpresa, slug }, select: { id: true } });
    if (!existente) return slug;
  }
  return `${base}-${Date.now()}`;
}

function layoutSerializado(layout: { versao: number; campos: Array<{ ordem: number }> }) {
  return JSON.stringify({ versao: layout.versao, campos: [...layout.campos].sort((a, b) => a.ordem - b.ordem) });
}

function podeEscrever(contexto: ContextoOperacao) {
  return contexto.origem === "WEB" || contexto.perfil !== "COLABORADOR";
}

export const produtosOperacoes = {
  listar: {
    async executar(contexto: ContextoOperacao, entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      const parsed = schemaListarProdutos.safeParse(entrada ?? {});
      if (!parsed.success) return validacao("Parâmetros de busca inválidos.");
      const where = { id_empresa: contexto.id_empresa };
      const orderBy = [{ ativo: "desc" }, { nome: "asc" }] as const;
      const pagina = paginacaoSolicitada(entrada);
      if (!pagina) {
        const produtos = await prisma.produto.findMany({ where, orderBy });
        return { ok: true, dados: { produtos } };
      }
      const [total, produtos] = await Promise.all([
        prisma.produto.count({ where }),
        prisma.produto.findMany({ where, orderBy, ...parametrosPaginacao(pagina) }),
      ]);
      return { ok: true, dados: { produtos, ...metadadosPaginacao(pagina, total) } };
    },
  },
  obter: {
    async executar(contexto: ContextoOperacao, entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      const parsed = schemaIdProduto.safeParse(entrada);
      if (!parsed.success) return validacao("Produto obrigatório.");
      const produto = await prisma.produto.findFirst({
        where: { id: parsed.data.id, id_empresa: contexto.id_empresa },
        include: { leads_produto: { select: { id: true, id_lead: true, criado_em: true }, orderBy: { criado_em: "desc" }, take: 10 } },
      });
      if (!produto) return naoEncontrado("Produto nao encontrado.");
      return { ok: true, dados: { produto } };
    },
  },
  criar: {
    async executar(contexto: ContextoOperacao, entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      if (!podeEscrever(contexto)) return semPermissao();
      const parsed = schemaCriarProduto.safeParse(entrada);
      if (!parsed.success) return validacao(mensagemErroValidacao(parsed.error));
      const dados = parsed.data;
      const slug = await gerarSlugDisponivel(contexto.id_empresa, dados.nome);
      const produto = await prisma.produto.create({ data: {
        id_empresa: contexto.id_empresa, nome: dados.nome, slug, descricao: dados.descricao ?? null,
        ativo: dados.ativo ?? true, schema_layout: layoutSerializado(dados.schema_layout),
      } });
      if (!produto) return validacao("Nao foi possivel criar o produto.");
      return { ok: true, dados: { produto } };
    },
  },
  atualizar: {
    async executar(contexto: ContextoOperacao, entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      if (!podeEscrever(contexto)) return semPermissao();
      const parsed = schemaAtualizarProduto.safeParse(entrada);
      if (!parsed.success) return validacao(mensagemErroValidacao(parsed.error));
      const { id, ...dados } = parsed.data;
      const existente = await prisma.produto.findFirst({ where: { id, id_empresa: contexto.id_empresa }, select: { id: true } });
      if (!existente) return naoEncontrado("Produto nao encontrado.");
      const data: { nome?: string; descricao?: string | null; ativo?: boolean; schema_layout?: string } = {};
      if (dados.nome !== undefined) data.nome = dados.nome;
      if (dados.descricao !== undefined) data.descricao = dados.descricao ?? null;
      if (dados.ativo !== undefined) data.ativo = dados.ativo;
      if (dados.schema_layout !== undefined) data.schema_layout = layoutSerializado(dados.schema_layout);
      const produto = await prisma.produto.update({ where: { id }, data });
      if (!produto) return validacao("Nao foi possivel atualizar o produto.");
      return { ok: true, dados: { produto } };
    },
  },
};
