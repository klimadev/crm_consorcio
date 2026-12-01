import { prisma } from "@/lib/prisma";
import { whereLeadsPorPerfil } from "@/lib/permissoes";
import { sessaoDoContexto } from "@/lib/contexto-operacao";
import type { CasoDeUso } from "@/lib/dominio";
import { esquemaCriarTransferencia, esquemaResponderTransferencia } from "@/lib/validacoes";
import { comErroInterno, esquemaIdLead, falha, sucesso, validarEntrada } from "./compartilhado";

const esquemaEntradaCriarTransferencia = esquemaCriarTransferencia.extend(esquemaIdLead.shape);
const esquemaEntradaResponderTransferencia = esquemaResponderTransferencia.extend(esquemaIdLead.shape);

function somenteColaborador(perfil: string, mensagem: string) {
  return perfil === "COLABORADOR" ? null : falha("SEM_PERMISSAO", mensagem);
}

export const criarTransferencia: CasoDeUso<unknown, unknown> = {
  executar: (contexto, entrada) => comErroInterno("Erro ao criar transferencia.", async () => {
    const negado = somenteColaborador(contexto.perfil, "Apenas colaboradores podem enviar convites de transferencia.");
    if (negado) return negado;
    const validacao = validarEntrada(esquemaEntradaCriarTransferencia, entrada);
    if (!validacao.ok) return validacao;
    const { id, id_funcionario_destino } = validacao.dados;
    const sessao = sessaoDoContexto(contexto);
    const whereLeads = await whereLeadsPorPerfil(sessao);
    const lead = await prisma.lead.findFirst({
      where: { id, ...whereLeads },
      select: { id: true, id_funcionario: true, id_empresa: true },
    });
    if (!lead) return falha("NAO_ENCONTRADO", "Lead nao encontrado.");
    if (lead.id_funcionario !== sessao.id_usuario) {
      return falha("SEM_PERMISSAO", "Voce so pode transferir seus proprios leads.");
    }
    if (id_funcionario_destino === sessao.id_usuario) {
      return falha("VALIDACAO", "Voce nao pode transferir um lead para si mesmo.");
    }

    const destinatario = await prisma.funcionario.findFirst({
      where: {
        id: id_funcionario_destino,
        id_empresa: sessao.id_empresa,
        cargo: "COLABORADOR",
        ativo: true,
      },
      select: { id: true, id_pdv: true, nome: true },
    });
    if (!destinatario) {
      return falha("VALIDACAO", "Destinatario invalido ou nao e um colaborador ativo.");
    }
    if (sessao.id_pdv && destinatario.id_pdv !== sessao.id_pdv) {
      return falha("VALIDACAO", "O destinatario deve pertencer ao seu PDV.");
    }
    const pendente = await prisma.transferenciaLead.findFirst({
      where: { id_lead: lead.id, status: "PENDENTE" },
    });
    if (pendente) return falha("CONFLITO", "Este lead ja possui uma transferencia pendente.");

    const transferencia = await prisma.transferenciaLead.create({
      data: {
        id_lead: lead.id,
        id_funcionario_origem: sessao.id_usuario,
        id_funcionario_destino,
        status: "PENDENTE",
      },
      select: {
        id: true,
        status: true,
        criado_em: true,
        funcionario_origem: { select: { id: true, nome: true } },
        funcionario_destino: { select: { id: true, nome: true } },
      },
    });
    return sucesso(transferencia);
  }),
};

class TransferenciaStaleError extends Error {}

export const responderTransferencia: CasoDeUso<unknown, unknown> = {
  executar: (contexto, entrada) => comErroInterno("Erro ao responder transferencia.", async () => {
    const negado = somenteColaborador(contexto.perfil, "Apenas colaboradores podem responder a transferencias.");
    if (negado) return negado;
    const validacao = validarEntrada(esquemaEntradaResponderTransferencia, entrada);
    if (!validacao.ok) return validacao;
    const { id, acao } = validacao.dados;
    const sessao = sessaoDoContexto(contexto);
    const transferencia = await prisma.transferenciaLead.findFirst({
      where: { id_lead: id, id_funcionario_destino: sessao.id_usuario, status: "PENDENTE" },
      include: { lead: { select: { id: true, id_funcionario: true, id_empresa: true } } },
    });
    if (!transferencia || transferencia.lead.id_empresa !== sessao.id_empresa) {
      return falha("NAO_ENCONTRADO", "Transferencia pendente nao encontrada para este lead.");
    }

    if (acao === "RECUSAR") {
      return prisma.$transaction(async (tx) => {
        const recusada = await tx.transferenciaLead.updateMany({
          where: {
            id: transferencia.id,
            id_lead: id,
            id_funcionario_destino: sessao.id_usuario,
            status: "PENDENTE",
          },
          data: { status: "RECUSADA", respondido_em: new Date() },
        });
        if (recusada.count !== 1) {
          return falha("NAO_ENCONTRADO", "Transferencia pendente nao encontrada para este lead.");
        }
        return sucesso({ mensagem: "Transferencia recusada." });
      });
    }

    const idPdv = sessao.id_pdv;
    if (!idPdv) {
      return falha("NAO_ENCONTRADO", "Transferencia pendente nao encontrada para este lead.");
    }

    try {
      return await prisma.$transaction(async (tx) => {
        const atual = await tx.transferenciaLead.findFirst({
          where: {
            id: transferencia.id,
            id_lead: id,
            id_funcionario_origem: transferencia.id_funcionario_origem,
            id_funcionario_destino: sessao.id_usuario,
            status: "PENDENTE",
            lead: {
              id_empresa: sessao.id_empresa,
              id_funcionario: transferencia.id_funcionario_origem,
              funcionario: { id_empresa: sessao.id_empresa, id_pdv: idPdv },
            },
            funcionario_origem: { id_empresa: sessao.id_empresa, id_pdv: idPdv },
            funcionario_destino: {
              id_empresa: sessao.id_empresa,
              id_pdv: idPdv,
              cargo: "COLABORADOR",
              ativo: true,
            },
          },
          select: { id: true, id_lead: true, id_funcionario_origem: true },
        });
        if (!atual) {
          return falha("NAO_ENCONTRADO", "Transferencia pendente nao encontrada para este lead.");
        }

        const aceita = await tx.transferenciaLead.updateMany({
          where: { id: atual.id, status: "PENDENTE" },
          data: { status: "ACEITA", respondido_em: new Date() },
        });
        if (aceita.count !== 1) {
          return falha("NAO_ENCONTRADO", "Transferencia pendente nao encontrada para este lead.");
        }

        const leadAtualizado = await tx.lead.updateMany({
          where: {
            id: atual.id_lead,
            id_empresa: sessao.id_empresa,
            id_funcionario: atual.id_funcionario_origem,
          },
          data: { id_funcionario: sessao.id_usuario },
        });
        if (leadAtualizado.count !== 1) throw new TransferenciaStaleError();

        return sucesso({ mensagem: "Transferencia aceita com sucesso." });
      });
    } catch (erro) {
      if (erro instanceof TransferenciaStaleError) {
        return falha("NAO_ENCONTRADO", "Transferencia pendente nao encontrada para este lead.");
      }
      throw erro;
    }
  }),
};

export const cancelarTransferencia: CasoDeUso<unknown, unknown> = {
  executar: (contexto, entrada) => comErroInterno("Erro ao cancelar transferencia.", async () => {
    const negado = somenteColaborador(contexto.perfil, "Apenas colaboradores podem cancelar transferencias.");
    if (negado) return negado;
    const validacao = validarEntrada(esquemaIdLead, entrada);
    if (!validacao.ok) return validacao;
    const sessao = sessaoDoContexto(contexto);
    const transferencia = await prisma.transferenciaLead.findFirst({
      where: {
        id_lead: validacao.dados.id,
        id_funcionario_origem: sessao.id_usuario,
        status: "PENDENTE",
      },
    });
    if (!transferencia) {
      return falha("NAO_ENCONTRADO", "Transferencia pendente nao encontrada para este lead.");
    }
    await prisma.transferenciaLead.update({
      where: { id: transferencia.id },
      data: { status: "RECUSADA", respondido_em: new Date() },
    });
    return sucesso({ mensagem: "Transferencia cancelada." });
  }),
};
