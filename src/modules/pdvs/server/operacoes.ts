import { z } from "zod";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import { prisma } from "@/lib/prisma";
import { esquemaAtualizarPdv, esquemaCriarPdv, mensagemErroValidacao } from "@/lib/validacoes";
import { erroInterno, naoEncontrado, semPermissao, validacao } from "@/lib/resultado-operacao";
import { esquemaPaginacaoMcp, metadadosPaginacao, paginacaoSolicitada, parametrosPaginacao } from "@/lib/mcp/paginacao";

export const schemaListarPdvs = z.object({
  pagina: esquemaPaginacaoMcp.shape.pagina.optional(),
  limite: esquemaPaginacaoMcp.shape.limite.optional(),
}).strict();
export const schemaIdPdv = z.object({ id: z.string().min(1, "PDV invalido.").describe("UUID do PDV.") }).strict();
export const schemaCriarPdv = esquemaCriarPdv;
export const schemaAtualizarPdv = esquemaAtualizarPdv.extend(schemaIdPdv.shape);

async function validarInstancia(contexto: ContextoOperacao, id?: string | null) {
  if (!id) return true;
  return Boolean(await prisma.whatsappInstancia.findFirst({ where: { id, id_empresa: contexto.id_empresa }, select: { id: true } }));
}

export const pdvsOperacoes = {
  listar: {
    async executar(contexto: ContextoOperacao, entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      const parsed = schemaListarPdvs.safeParse(entrada ?? {});
      if (!parsed.success) return validacao("Parâmetros de busca inválidos.");
      const idPdvRestrito = contexto.perfil === "EMPRESA" ? null : contexto.id_pdv;
      if (contexto.perfil !== "EMPRESA" && !idPdvRestrito) return { ok: true, dados: { pdvs: [] } };
      const where = { id_empresa: contexto.id_empresa, ...(idPdvRestrito ? { id: idPdvRestrito } : {}) };
      const select = {
        id: true, nome: true, id_whatsapp_instancia: true,
        whatsapp_instancia: { select: { id: true, nome: true, status: true } },
        funcionarios: { where: { id_empresa: contexto.id_empresa }, select: { id: true, nome: true, cargo: true, ativo: true }, orderBy: [{ ativo: "desc" }, { nome: "asc" }] },
      } as const;
      const pagina = paginacaoSolicitada(entrada);
      if (!pagina) {
        const pdvs = await prisma.pdv.findMany({ where, select, orderBy: { nome: "asc" } });
        return { ok: true, dados: { pdvs } };
      }
      const [total, pdvs] = await Promise.all([
        prisma.pdv.count({ where }),
        prisma.pdv.findMany({ where, select, orderBy: { nome: "asc" }, ...parametrosPaginacao(pagina) }),
      ]);
      return { ok: true, dados: { pdvs, ...metadadosPaginacao(pagina, total) } };
    },
  },
  criar: {
    async executar(contexto: ContextoOperacao, entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      if (contexto.perfil !== "EMPRESA") return semPermissao("Somente EMPRESA pode alterar PDVs.");
      const parsed = schemaCriarPdv.safeParse(entrada);
      if (!parsed.success) return validacao(mensagemErroValidacao(parsed.error));
      if (!await validarInstancia(contexto, parsed.data.id_whatsapp_instancia)) return validacao("Instancia WhatsApp invalida para a empresa.");
      try {
        const pdv = await prisma.pdv.create({ data: { nome: parsed.data.nome, id_empresa: contexto.id_empresa, id_whatsapp_instancia: parsed.data.id_whatsapp_instancia ?? null } });
        return { ok: true, dados: { pdv } };
      } catch { return erroInterno("Erro ao criar PDV."); }
    },
  },
  atualizar: {
    async executar(contexto: ContextoOperacao, entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      const parsed = schemaAtualizarPdv.safeParse(entrada);
      if (!parsed.success) return validacao(mensagemErroValidacao(parsed.error));
      const { id, ...payload } = parsed.data;
      const permitido = contexto.perfil === "EMPRESA" || (contexto.origem === "WEB" && contexto.perfil === "GERENTE" && contexto.id_pdv === id);
      if (!permitido) return semPermissao("Sem permissao para alterar este PDV.");
      if (!await validarInstancia(contexto, payload.id_whatsapp_instancia)) return validacao("Instancia WhatsApp invalida para a empresa.");
      const data: { nome?: string; id_whatsapp_instancia?: string | null } = {};
      if (payload.nome !== undefined) data.nome = payload.nome;
      if (payload.id_whatsapp_instancia !== undefined) data.id_whatsapp_instancia = payload.id_whatsapp_instancia;
      const atualizados = await prisma.pdv.updateMany({ where: { id, id_empresa: contexto.id_empresa }, data });
      if (atualizados.count === 0) return naoEncontrado("PDV nao encontrado.");
      return { ok: true, dados: { ok: true } };
    },
  },
  excluir: {
    async executar(contexto: ContextoOperacao, entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      if (contexto.perfil !== "EMPRESA") return semPermissao("Somente EMPRESA pode alterar PDVs.");
      const parsed = schemaIdPdv.safeParse(entrada);
      if (!parsed.success) return validacao("PDV obrigatório.");
      const vinculados = await prisma.funcionario.count({ where: { id_empresa: contexto.id_empresa, id_pdv: parsed.data.id } });
      if (vinculados > 0) return validacao("Nao e possivel excluir PDV com colaboradores vinculados. Realoque-os antes de excluir.");
      const deletados = await prisma.pdv.deleteMany({ where: { id: parsed.data.id, id_empresa: contexto.id_empresa } });
      if (deletados.count === 0) return naoEncontrado("PDV nao encontrado.");
      return { ok: true, dados: { ok: true } };
    },
  },
};
