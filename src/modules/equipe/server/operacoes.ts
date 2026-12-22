import bcrypt from "bcryptjs";
import { z } from "zod";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import { sessaoDoContexto } from "@/lib/contexto-operacao";
import { prisma } from "@/lib/prisma";
import {
  podeAdicionarColaboradorNoPdv, podeAdicionarFuncionario, podeEditarEquipe,
  podeEditarFuncionarioNoPdv, podeExecutarAcoesEmLote, podeGerenciarRecursoNoPdv,
  podeInativarComReatribuicao, podeVerEquipe,
} from "@/lib/permissoes";
import {
  CARGOS_EQUIPE, mensagemErroValidacao, schemaAcaoLoteFuncionarios,
  schemaAlterarSenhaFuncionario, schemaAtualizarFuncionario, schemaInativarFuncionario,
  schemaListarFuncionarios,
} from "@/lib/validacoes";
import { correspondeBusca, normalizarTextoParaBusca } from "@/lib/busca";
import { conflito, erroInterno, naoEncontrado, semPermissao, validacao } from "@/lib/resultado-operacao";

export const schemaListarEquipe = schemaListarFuncionarios;
export const schemaCriarFuncionario = z.object({
  nome: z.string().trim().min(2, "Nome deve ter ao menos 2 caracteres.").max(200, "Nome muito longo.").describe("Nome completo do funcionário."),
  email: z.string().trim().email("E-mail invalido.").describe("E-mail de login do funcionário."),
  senha: z.string().min(6, "Senha precisa ter ao menos 6 caracteres.").max(100, "Senha muito longa.").describe("Senha inicial do funcionário."),
  cargo: z.enum(CARGOS_EQUIPE, { message: "Cargo invalido." }).describe("Cargo do funcionário."),
  id_pdv: z.string().min(1, "PDV invalido.").describe("UUID do PDV do funcionário."),
}).strict();
const schemaIdFuncionario = z.object({ id: z.string().min(1, "Funcionario invalido.").describe("UUID do funcionário.") }).strict();
export const schemaAtualizarFuncionarioCompleto = schemaAtualizarFuncionario.extend(schemaIdFuncionario.shape);
export const schemaLoteFuncionarios = schemaAcaoLoteFuncionarios;
export const schemaSenhaFuncionario = schemaAlterarSenhaFuncionario.extend(schemaIdFuncionario.shape);
export const schemaInativarFuncionarioCompleto = schemaInativarFuncionario.extend(schemaIdFuncionario.shape);

function erroValidacao<T>(error: z.ZodError): ResultadoOperacao<T> {
  return validacao(mensagemErroValidacao(error));
}

const selectFuncionarioSeguro = {
  id: true, id_empresa: true, id_pdv: true, nome: true, email: true, cargo: true,
  ativo: true, criado_em: true, atualizado_em: true, inativado_em: true,
  pdv: { select: { id: true, nome: true } },
} as const;

export const equipeOperacoes = {
  listar: {
    async executar(contexto: ContextoOperacao, entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      const sessao = sessaoDoContexto(contexto);
      if (!podeVerEquipe(sessao)) return semPermissao();
      const parsed = schemaListarEquipe.safeParse(entrada);
      if (!parsed.success) return validacao("Parâmetros de busca inválidos.");
      const filtros = parsed.data;
      const termoNormalizado = normalizarTextoParaBusca(filtros.busca ?? "");
      const idPdvSessao = sessao.perfil === "GERENTE" ? sessao.id_pdv : null;
      if (sessao.perfil === "GERENTE" && (!idPdvSessao || (filtros.id_pdv && filtros.id_pdv !== idPdvSessao))) return semPermissao();
      const whereBase = {
        id_empresa: sessao.id_empresa,
        ...(filtros.cargo !== "TODOS" ? { cargo: filtros.cargo } : {}),
        ...(idPdvSessao ? { id_pdv: idPdvSessao } : {}),
        ...(filtros.id_pdv && sessao.perfil === "EMPRESA" ? { id_pdv: filtros.id_pdv } : {}),
      };
      const where = { ...whereBase, ...(filtros.status !== "TODOS" ? { ativo: filtros.status === "ATIVO" } : {}) };
      const orderByMap = {
        nome: { nome: filtros.direcao }, email: { email: filtros.direcao }, cargo: { cargo: filtros.direcao },
        status: { ativo: filtros.direcao === "asc" ? "desc" : "asc" }, pdv: { pdv: { nome: filtros.direcao } }, criado_em: { criado_em: filtros.direcao },
      } as const;
      const skip = (filtros.pagina - 1) * filtros.por_pagina;
      // Busca: casamento sem acento nos dois lados (termo + dado armazenado).
      // Query minima escopada: ids + campos de busca dentro dos filtros nao-de-busca.
      let idsBusca: string[] | undefined;
      if (termoNormalizado) {
        const candidatos = await prisma.funcionario.findMany({
          where: whereBase,
          select: {
            id: true,
            nome: true,
            email: true,
            cargo: true,
            pdv: { select: { nome: true } },
          },
        });
        idsBusca = candidatos
          .filter(
            (funcionario) =>
              correspondeBusca(funcionario.nome, termoNormalizado) ||
              correspondeBusca(funcionario.email, termoNormalizado) ||
              correspondeBusca(funcionario.cargo, termoNormalizado) ||
              correspondeBusca(funcionario.pdv?.nome, termoNormalizado),
          )
          .map((funcionario) => funcionario.id);
      }
      const whereComBusca = idsBusca ? { ...where, id: { in: idsBusca } } : where;
      const [total, funcionarios, ativos, inativos, gerentes, colaboradores] = await Promise.all([
        prisma.funcionario.count({ where: whereComBusca }),
        prisma.funcionario.findMany({
          where: whereComBusca,
          orderBy: orderByMap[filtros.ordenar_por],
          skip,
          take: filtros.por_pagina,
          select: selectFuncionarioSeguro,
        }),
        prisma.funcionario.count({ where: { ...whereBase, ativo: true } }),
        prisma.funcionario.count({ where: { ...whereBase, ativo: false } }),
        prisma.funcionario.count({ where: { ...whereBase, cargo: "GERENTE" } }),
        prisma.funcionario.count({ where: { ...whereBase, cargo: "COLABORADOR" } }),
      ]);
      return { ok: true, dados: {
        funcionarios,
        paginacao: { pagina: filtros.pagina, por_pagina: filtros.por_pagina, total, total_paginas: Math.max(1, Math.ceil(total / filtros.por_pagina)) },
        kpis: { total: ativos + inativos, ativos, inativos, gerentes, colaboradores },
      } };
    },
  },
  criar: {
    async executar(contexto: ContextoOperacao, entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      const sessao = sessaoDoContexto(contexto);
      if (!podeVerEquipe(sessao)) return semPermissao();
      const permissao = podeAdicionarFuncionario(sessao);
      if (!permissao.pode) return semPermissao();
      const parsed = schemaCriarFuncionario.safeParse(entrada);
      if (!parsed.success) return validacao("Preencha todos os campos.");
      const nome = parsed.data.nome.trim();
      const email = parsed.data.email.trim().toLowerCase();
      const senha = parsed.data.senha;
      const cargo = parsed.data.cargo;
      let id_pdv = parsed.data.id_pdv;
      if (!nome || !email || !senha || !cargo || !id_pdv) return validacao("Preencha todos os campos.");
      if (sessao.perfil === "GERENTE" && (!sessao.id_pdv || !podeAdicionarColaboradorNoPdv(sessao, cargo, id_pdv))) {
        return semPermissao("Gerentes podem adicionar apenas colaboradores no proprio PDV.");
      }
      if (permissao.idPdvPermitido) id_pdv = permissao.idPdvPermitido;
      if (!["COLABORADOR", "GERENTE", "ADMINISTRADOR", "ADMINISTRADOR_FINANCEIRO"].includes(cargo)) return validacao("Cargo invalido.");
      if (sessao.perfil !== "EMPRESA" && cargo === "ADMINISTRADOR_FINANCEIRO") return semPermissao("Apenas EMPRESA pode criar Administrador Financeiro.");
      const pdv = await prisma.pdv.findFirst({ where: { id: id_pdv, id_empresa: sessao.id_empresa } });
      if (!pdv) return naoEncontrado("PDV nao encontrado.");
      const emailExistente = await prisma.funcionario.findFirst({ where: { email, id_empresa: sessao.id_empresa }, select: { id: true } });
      if (emailExistente) return conflito("Email ja cadastrado.");
      const senha_hash = await bcrypt.hash(senha, 10);
      try {
        const funcionario = await prisma.funcionario.create({ data: { id_empresa: sessao.id_empresa, id_pdv, nome, email, senha_hash, cargo }, select: selectFuncionarioSeguro });
        return { ok: true, dados: { funcionario } };
      } catch (erro: unknown) {
        const prismaErro = erro as { code?: string };
        if (prismaErro.code === "P2002") return conflito("Email ja cadastrado.");
        throw erro;
      }
    },
  },
  atualizar: {
    async executar(contexto: ContextoOperacao, entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      const sessao = sessaoDoContexto(contexto);
      if (!podeEditarEquipe(sessao)) return semPermissao();
      const parsed = schemaAtualizarFuncionarioCompleto.safeParse(entrada);
      if (!parsed.success) return erroValidacao(parsed.error);
      const { id, nome, cargo, id_pdv } = parsed.data;
      const email = parsed.data.email ? parsed.data.email.toLowerCase() : undefined;
      const atual = await prisma.funcionario.findFirst({ where: { id, id_empresa: sessao.id_empresa }, select: { id: true, nome: true, email: true, cargo: true, id_pdv: true } });
      if (!atual) return naoEncontrado("Funcionario nao encontrado.");
      if (!podeEditarFuncionarioNoPdv(sessao, atual.id_pdv, atual.cargo, cargo, id_pdv)) return semPermissao("Sem permissao para editar este colaborador com os dados informados.");
      const pdv = await prisma.pdv.findFirst({ where: { id: id_pdv, id_empresa: sessao.id_empresa }, select: { id: true } });
      if (!pdv) return naoEncontrado("PDV nao encontrado.");
      try {
        await prisma.$transaction(async (tx) => {
          await tx.funcionario.updateMany({ where: { id, id_empresa: sessao.id_empresa }, data: { nome, ...(email ? { email } : {}), cargo, id_pdv } });
          const auditorias = [
            { campo: "nome", anterior: atual.nome, novo: nome },
            ...(email ? [{ campo: "email", anterior: atual.email, novo: email }] : []),
            { campo: "cargo", anterior: atual.cargo, novo: cargo }, { campo: "id_pdv", anterior: atual.id_pdv, novo: id_pdv },
          ].filter((item) => item.anterior !== item.novo);
          if (auditorias.length > 0) await tx.auditoriaEquipe.createMany({ data: auditorias.map((item) => ({
            id_empresa: sessao.id_empresa, id_funcionario_alvo: id, acao: "ATUALIZAR_DADOS_FUNCIONARIO", campo: item.campo,
            valor_anterior: item.anterior, valor_novo: item.novo, autor_tipo: sessao.perfil, autor_id: sessao.id_usuario,
          })) });
        });
        return { ok: true, dados: { ok: true } };
      } catch { return erroInterno("Erro ao atualizar funcionario."); }
    },
  },
  senha: {
    async executar(contexto: ContextoOperacao, entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      const sessao = sessaoDoContexto(contexto);
      if (!podeEditarEquipe(sessao)) return semPermissao();
      const parsed = schemaSenhaFuncionario.safeParse(entrada);
      if (!parsed.success) return erroValidacao(parsed.error);
      const { id, senha } = parsed.data;
      const atual = await prisma.funcionario.findFirst({ where: { id, id_empresa: sessao.id_empresa }, select: { id: true, nome: true, cargo: true, id_pdv: true } });
      if (!atual) return naoEncontrado("Funcionario nao encontrado.");
      if (!podeEditarFuncionarioNoPdv(sessao, atual.id_pdv, atual.cargo, atual.cargo, atual.id_pdv)) return semPermissao();
      try {
        const senha_hash = await bcrypt.hash(senha, 10);
        await prisma.$transaction(async (tx) => {
          await tx.funcionario.updateMany({ where: { id, id_empresa: sessao.id_empresa }, data: { senha_hash } });
          await tx.auditoriaEquipe.create({ data: {
            id_empresa: sessao.id_empresa, id_funcionario_alvo: id, acao: "REDEFINIR_SENHA", campo: "senha_hash",
            valor_anterior: "[oculto]", valor_novo: "[redefinida]", autor_tipo: sessao.perfil, autor_id: sessao.id_usuario,
          } });
        });
        return { ok: true, dados: { ok: true } };
      } catch { return erroInterno("Erro ao redefinir senha."); }
    },
  },
  inativar: {
    async executar(contexto: ContextoOperacao, entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      const sessao = sessaoDoContexto(contexto);
      if (!podeInativarComReatribuicao(sessao)) return semPermissao();
      const parsed = schemaInativarFuncionarioCompleto.safeParse(entrada);
      if (!parsed.success) return erroValidacao(parsed.error);
      const { id, id_funcionario_destino, observacao } = parsed.data;
      if (id_funcionario_destino === id) return validacao("Selecione um colaborador de destino diferente.");
      const origem = await prisma.funcionario.findFirst({ where: { id, id_empresa: sessao.id_empresa }, select: { id: true, nome: true, ativo: true, id_pdv: true } });
      if (!origem) return naoEncontrado("Funcionario nao encontrado.");
      if (!origem.ativo) return validacao("Funcionario ja esta inativo.");
      if (sessao.perfil === "GERENTE" && sessao.id_pdv && origem.id_pdv !== sessao.id_pdv) return semPermissao("Voce só pode inativar colaboradores do seu PDV.");
      const destino = await prisma.funcionario.findFirst({ where: { id: id_funcionario_destino, id_empresa: sessao.id_empresa, ativo: true }, select: { id: true, nome: true, id_pdv: true } });
      if (!destino) return validacao("Colaborador de destino invalido ou inativo.");
      if (destino.id_pdv !== origem.id_pdv) return validacao("O colaborador de destino precisa ser ativo e pertencer ao mesmo PDV.");
      const quantidadeLeads = await prisma.lead.count({ where: { id_empresa: sessao.id_empresa, id_funcionario: id } });
      try {
        await prisma.$transaction(async (tx) => {
          await tx.lead.updateMany({ where: { id_empresa: sessao.id_empresa, id_funcionario: id }, data: { id_funcionario: id_funcionario_destino } });
          await tx.funcionario.updateMany({ where: { id, id_empresa: sessao.id_empresa }, data: { ativo: false, inativado_em: new Date() } });
          await tx.reatribuicaoFuncionario.create({ data: {
            id_empresa: sessao.id_empresa, id_funcionario_origem: id, id_funcionario_destino, quantidade_leads: quantidadeLeads,
            observacao, criado_por_tipo: sessao.perfil, criado_por_id: sessao.id_usuario,
          } });
          await tx.auditoriaEquipe.createMany({ data: [
            { id_empresa: sessao.id_empresa, id_funcionario_alvo: id, acao: "INATIVAR_FUNCIONARIO", valor_anterior: "ATIVO", valor_novo: "INATIVO", observacao, autor_tipo: sessao.perfil, autor_id: sessao.id_usuario },
            { id_empresa: sessao.id_empresa, id_funcionario_alvo: id, acao: "REATRIBUIR_LEADS_FUNCIONARIO", valor_anterior: origem.nome, valor_novo: destino.nome, observacao: `Leads reatribuidos: ${quantidadeLeads}`, autor_tipo: sessao.perfil, autor_id: sessao.id_usuario },
          ] });
        });
      } catch { return erroInterno("Erro ao inativar funcionario."); }
      return { ok: true, dados: { ok: true, leads_reatribuidos: quantidadeLeads } };
    },
  },
  lote: {
    async executar(contexto: ContextoOperacao, entrada: unknown): Promise<ResultadoOperacao<unknown>> {
      const sessao = sessaoDoContexto(contexto);
      if (!podeExecutarAcoesEmLote(sessao)) return semPermissao();
      const parsed = schemaLoteFuncionarios.safeParse(entrada);
      if (!parsed.success) return erroValidacao(parsed.error);
      const payload = parsed.data;
      const ids = [...new Set(payload.ids)];
      if (payload.acao === "ALTERAR_CARGO" && !payload.cargo) return validacao("Cargo obrigatorio para esta acao.");
      if (payload.acao === "ALTERAR_PDV" && !payload.id_pdv) return validacao("PDV obrigatorio para esta acao.");
      if (payload.acao === "INATIVAR" && !payload.id_funcionario_destino) return validacao("Destino obrigatorio para inativacao em lote.");
      if (payload.id_pdv) {
        const pdv = await prisma.pdv.findFirst({ where: { id: payload.id_pdv, id_empresa: sessao.id_empresa }, select: { id: true } });
        if (!pdv) return naoEncontrado("PDV nao encontrado.");
      }
      const destino = payload.id_funcionario_destino ? await prisma.funcionario.findFirst({
        where: { id: payload.id_funcionario_destino, id_empresa: sessao.id_empresa, ativo: true }, select: { id: true, nome: true, id_pdv: true, cargo: true },
      }) : null;
      if (payload.acao === "INATIVAR" && !destino) return validacao("Destino invalido para reatribuicao.");
      const funcionarios = await prisma.funcionario.findMany({ where: { id_empresa: sessao.id_empresa, id: { in: ids } }, select: { id: true, nome: true, cargo: true, id_pdv: true, ativo: true } });
      if (sessao.perfil === "GERENTE") {
        if (!sessao.id_pdv) return semPermissao();
        if (payload.acao === "ALTERAR_PDV" && payload.id_pdv && payload.id_pdv !== sessao.id_pdv) return semPermissao("Gerentes nao podem mover colaboradores para outro PDV.");
        if (payload.acao === "ALTERAR_CARGO" && payload.cargo !== "COLABORADOR") return semPermissao("Gerentes podem definir apenas o cargo COLABORADOR.");
        if (payload.acao === "INATIVAR" && destino && !podeGerenciarRecursoNoPdv(sessao, destino.id_pdv)) return semPermissao("Destino de inativacao precisa estar no mesmo PDV do gerente.");
      }
      const porId = new Map(funcionarios.map((item) => [item.id, item]));
      const resultado = { processados: ids.length, atualizados: 0, falhas: [] as Array<{ id: string; motivo: string }> };
      for (const id of ids) {
        const atual = porId.get(id);
        if (!atual) { resultado.falhas.push({ id, motivo: "Funcionario nao encontrado." }); continue; }
        if (sessao.perfil === "GERENTE") {
          if (!podeGerenciarRecursoNoPdv(sessao, atual.id_pdv)) { resultado.falhas.push({ id, motivo: "Sem permissao para colaborar fora do proprio PDV." }); continue; }
          if (atual.cargo !== "COLABORADOR") { resultado.falhas.push({ id, motivo: "Gerente so pode alterar colaboradores." }); continue; }
        }
        if (payload.acao === "INATIVAR" && payload.id_funcionario_destino === id) { resultado.falhas.push({ id, motivo: "Destino deve ser diferente do colaborador de origem." }); continue; }
        try {
          if (payload.acao === "ATIVAR") {
            await prisma.funcionario.update({ where: { id: atual.id }, data: { ativo: true, inativado_em: null } });
            await prisma.auditoriaEquipe.create({ data: { id_empresa: sessao.id_empresa, id_funcionario_alvo: atual.id, acao: "ATIVAR_FUNCIONARIO", valor_anterior: atual.ativo ? "ATIVO" : "INATIVO", valor_novo: "ATIVO", autor_tipo: sessao.perfil, autor_id: sessao.id_usuario } });
            resultado.atualizados += 1; continue;
          }
          if (payload.acao === "ALTERAR_CARGO" && payload.cargo) {
            await prisma.funcionario.update({ where: { id: atual.id }, data: { cargo: payload.cargo } });
            await prisma.auditoriaEquipe.create({ data: { id_empresa: sessao.id_empresa, id_funcionario_alvo: atual.id, acao: "ATUALIZAR_CARGO_FUNCIONARIO", campo: "cargo", valor_anterior: atual.cargo, valor_novo: payload.cargo, autor_tipo: sessao.perfil, autor_id: sessao.id_usuario } });
            resultado.atualizados += 1; continue;
          }
          if (payload.acao === "ALTERAR_PDV" && payload.id_pdv) {
            if (sessao.perfil === "GERENTE" && payload.id_pdv !== atual.id_pdv) { resultado.falhas.push({ id, motivo: "Gerente nao pode alterar PDV de colaborador." }); continue; }
            await prisma.funcionario.update({ where: { id: atual.id }, data: { id_pdv: payload.id_pdv } });
            await prisma.auditoriaEquipe.create({ data: { id_empresa: sessao.id_empresa, id_funcionario_alvo: atual.id, acao: "ATUALIZAR_PDV_FUNCIONARIO", campo: "id_pdv", valor_anterior: atual.id_pdv, valor_novo: payload.id_pdv, autor_tipo: sessao.perfil, autor_id: sessao.id_usuario } });
            resultado.atualizados += 1; continue;
          }
          if (payload.acao === "INATIVAR" && payload.id_funcionario_destino && destino) {
            const quantidadeLeads = await prisma.lead.count({ where: { id_empresa: sessao.id_empresa, id_funcionario: atual.id } });
            await prisma.$transaction(async (tx) => {
              await tx.lead.updateMany({ where: { id_empresa: sessao.id_empresa, id_funcionario: atual.id }, data: { id_funcionario: payload.id_funcionario_destino } });
              await tx.funcionario.update({ where: { id: atual.id }, data: { ativo: false, inativado_em: new Date() } });
              await tx.reatribuicaoFuncionario.create({ data: { id_empresa: sessao.id_empresa, id_funcionario_origem: atual.id, id_funcionario_destino: destino.id, quantidade_leads: quantidadeLeads, observacao: payload.observacao, criado_por_tipo: sessao.perfil, criado_por_id: sessao.id_usuario } });
              await tx.auditoriaEquipe.createMany({ data: [
                { id_empresa: sessao.id_empresa, id_funcionario_alvo: atual.id, acao: "INATIVAR_FUNCIONARIO", valor_anterior: atual.ativo ? "ATIVO" : "INATIVO", valor_novo: "INATIVO", observacao: payload.observacao, autor_tipo: sessao.perfil, autor_id: sessao.id_usuario },
                { id_empresa: sessao.id_empresa, id_funcionario_alvo: atual.id, acao: "REATRIBUIR_LEADS_FUNCIONARIO", valor_anterior: atual.nome, valor_novo: destino.nome, observacao: `Leads reatribuidos: ${quantidadeLeads}`, autor_tipo: sessao.perfil, autor_id: sessao.id_usuario },
              ] });
            });
            resultado.atualizados += 1; continue;
          }
          resultado.falhas.push({ id, motivo: "Acao nao suportada para o item." });
        } catch { resultado.falhas.push({ id, motivo: "Erro ao processar colaborador." }); }
      }
      return { ok: true, dados: { ok: resultado.falhas.length === 0, ...resultado } };
    },
  },
};
