import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { whereLeadsPorPerfil } from "@/lib/permissoes";
import { sessaoDoContexto } from "@/lib/contexto-operacao";
import type { CasoDeUso } from "@/lib/dominio";
import { esquemaAnexarProdutoLead, esquemaAtualizarProdutoLead } from "@/lib/validacoes";
import { comErroInterno, esquemaIdLead, falha, sucesso, validarEntrada } from "./compartilhado";

const esquemaEntradaAnexarProduto = esquemaAnexarProdutoLead.extend(esquemaIdLead.shape);
const esquemaEntradaProdutoLead = esquemaIdLead.extend({
  leadProdutoId: z.string().trim().min(1, "Produto do lead obrigatorio."),
});
const esquemaEntradaAtualizarProduto = esquemaAtualizarProdutoLead.extend(esquemaEntradaProdutoLead.shape);
const includeProduto = {
  produto: { select: { id: true, nome: true, slug: true, ativo: true } },
} as const;

async function leadVisivel(contexto: Parameters<typeof sessaoDoContexto>[0], id: string) {
  const sessao = sessaoDoContexto(contexto);
  const whereLeads = await whereLeadsPorPerfil(sessao);
  return prisma.lead.findFirst({ where: { id, ...whereLeads }, select: { id: true } });
}

export const listarProdutosLead: CasoDeUso<unknown, unknown> = {
  executar: (contexto, entrada) => comErroInterno("Erro ao listar produtos do lead.", async () => {
    const validacao = validarEntrada(esquemaIdLead, entrada);
    if (!validacao.ok) return validacao;
    const { id } = validacao.dados;
    const lead = await leadVisivel(contexto, id);
    if (!lead) return falha("NAO_ENCONTRADO", "Lead nao encontrado.");
    const produtos = await prisma.leadProduto.findMany({
      where: { id_empresa: contexto.id_empresa, id_lead: id },
      include: includeProduto,
      orderBy: { criado_em: "desc" },
    });
    return sucesso({ produtos });
  }),
};

export const anexarProdutoLead: CasoDeUso<unknown, unknown> = {
  executar: (contexto, entrada) => comErroInterno("Erro ao anexar produto ao lead.", async () => {
    const validacao = validarEntrada(esquemaEntradaAnexarProduto, entrada);
    if (!validacao.ok) return validacao;
    const { id, ...dados } = validacao.dados;
    const [lead, produto] = await Promise.all([
      leadVisivel(contexto, id),
      prisma.produto.findFirst({
        where: { id: dados.id_produto, id_empresa: contexto.id_empresa, ativo: true },
        select: { id: true, nome: true, schema_layout: true },
      }),
    ]);
    if (!lead) return falha("NAO_ENCONTRADO", "Lead nao encontrado.");
    if (!produto) return falha("VALIDACAO", "Produto invalido para a empresa.");
    const leadProduto = await prisma.leadProduto.create({
      data: {
        id_empresa: contexto.id_empresa,
        id_lead: id,
        id_produto: produto.id,
        nome_snapshot: produto.nome,
        schema_snapshot: produto.schema_layout,
        valores_layout: JSON.stringify(dados.valores_layout),
        observacoes: dados.observacoes ?? null,
      },
      include: includeProduto,
    });
    return sucesso({ produto: leadProduto });
  }),
};

export const atualizarProdutoLead: CasoDeUso<unknown, unknown> = {
  executar: (contexto, entrada) => comErroInterno("Erro ao atualizar produto do lead.", async () => {
    const validacao = validarEntrada(esquemaEntradaAtualizarProduto, entrada);
    if (!validacao.ok) return validacao;
    const { id, leadProdutoId, ...dados } = validacao.dados;
    const lead = await leadVisivel(contexto, id);
    if (!lead) return falha("NAO_ENCONTRADO", "Lead nao encontrado.");
    const leadProduto = await prisma.leadProduto.findFirst({
      where: { id: leadProdutoId, id_lead: id, id_empresa: contexto.id_empresa },
      select: { id: true },
    });
    if (!leadProduto) return falha("NAO_ENCONTRADO", "Produto vinculado ao lead nao encontrado.");
    const atualizado = await prisma.leadProduto.update({
      where: { id: leadProdutoId },
      data: {
        valores_layout: dados.valores_layout ? JSON.stringify(dados.valores_layout) : undefined,
        observacoes: dados.observacoes !== undefined ? dados.observacoes ?? null : undefined,
      },
      include: includeProduto,
    });
    return sucesso({ produto: atualizado });
  }),
};

export const removerProdutoLead: CasoDeUso<unknown, unknown> = {
  executar: (contexto, entrada) => comErroInterno("Erro ao remover produto do lead.", async () => {
    const validacao = validarEntrada(esquemaEntradaProdutoLead, entrada);
    if (!validacao.ok) return validacao;
    const { id, leadProdutoId } = validacao.dados;
    const lead = await leadVisivel(contexto, id);
    if (!lead) return falha("NAO_ENCONTRADO", "Lead nao encontrado.");
    const leadProduto = await prisma.leadProduto.findFirst({
      where: { id: leadProdutoId, id_lead: id, id_empresa: contexto.id_empresa },
      select: { id: true },
    });
    if (!leadProduto) return falha("NAO_ENCONTRADO", "Produto vinculado ao lead nao encontrado.");
    await prisma.leadProduto.delete({ where: { id: leadProdutoId } });
    return sucesso({ ok: true });
  }),
};
