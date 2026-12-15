import { prisma } from "@/lib/prisma";
import { whereLeadsPorPerfil } from "@/lib/permissoes";
import { sessaoDoContexto } from "@/lib/contexto-operacao";
import type { CasoDeUso } from "@/lib/dominio";
import { esquemaMoverLead } from "@/lib/validacoes";
import {
  cancelarAgendamentosPorLead,
  executarAutomacoesLeadStageChanged,
} from "@/lib/whatsapp-automations";
import { comErroInterno, esquemaIdLead, falha, sucesso, validarEntrada } from "./compartilhado";
import { registrarHistoricoMovimentacao } from "@/lib/historico-movimentacao";

const esquemaEntradaMoverLead = esquemaMoverLead.extend(esquemaIdLead.shape);

export const moverLead: CasoDeUso<unknown, unknown> = {
  executar: (contexto, entrada) => comErroInterno("Erro ao mover lead.", async () => {
    const validacao = validarEntrada(esquemaEntradaMoverLead, entrada);
    if (!validacao.ok) return validacao;
    const { id, ...dados } = validacao.dados;
    const sessao = sessaoDoContexto(contexto);
    const whereLeads = await whereLeadsPorPerfil(sessao);
    const lead = await prisma.lead.findFirst({
      where: { id, ...whereLeads },
      include: {
        estagio: { select: { id: true, nome: true, tipo: true } },
        funcionario: { select: { id_pdv: true } },
      },
    });
    if (!lead) return falha("NAO_ENCONTRADO", "Lead nao encontrado.");

    const estagioDestino = await prisma.estagioFunil.findFirst({
      where: { id: dados.id_estagio, id_empresa: sessao.id_empresa },
    });
    if (!estagioDestino) return falha("VALIDACAO", "Estagio destino invalido.");
    if (estagioDestino.tipo === "PERDIDO" && !dados.motivo_perda?.trim()) {
      return falha("VALIDACAO", "Motivo de perda e obrigatorio.");
    }

    const isMovingToGanho = estagioDestino.tipo === "GANHO";
    const hasAprovacao = Boolean(lead.aprovado_em && lead.aprovado_por);
    const hasDocumento = Boolean(lead.documento_aprovacao_url);
    let estagioEfetivo = estagioDestino;
    let mensagemMovimentacao: string | undefined;

    if (isMovingToGanho && !hasAprovacao) {
      if (!hasDocumento) {
        return falha(
          "VALIDACAO",
          "O lead precisa ter um documento de aprovação anexado antes de ser movido para Fechado.",
        );
      }
      const estagioPreAprovacao = await prisma.estagioFunil.findFirst({
        where: { id_empresa: sessao.id_empresa, nome: "Pré Aprovação", tipo: "ABERTO" },
      });
      if (!estagioPreAprovacao) {
        return falha("VALIDACAO", "Estágio Pré Aprovação não configurado para esta empresa.");
      }
      estagioEfetivo = estagioPreAprovacao;
      mensagemMovimentacao = "Lead enviado para Pré Aprovação com pendência de análise da EMPRESA. Aprovação da EMPRESA é obrigatória antes de Fechado.";
    }

    if (lead.estagio.id === estagioEfetivo.id) {
      console.info(`[LEAD_MOVE] leadId=${lead.id} status=NOOP motivo=mesmo_estagio`);
      return sucesso({ lead, mensagem: "Lead ja esta neste estagio.", noop: true });
    }

    const dadosAtualizacao = {
      id_estagio: estagioEfetivo.id,
      motivo_perda: estagioEfetivo.tipo === "PERDIDO" ? dados.motivo_perda?.trim() : null,
      aprovado_em: estagioEfetivo.tipo === "ABERTO" ? null : undefined,
      aprovado_por: estagioEfetivo.tipo === "ABERTO" ? null : undefined,
    };

    if (contexto.dry_run || !contexto.permitir_outbound_whatsapp) {
      const leadAtualizado = await prisma.$transaction(async (tx) => {
        const atualizado = await tx.lead.update({ where: { id: lead.id }, data: dadosAtualizacao });
        await tx.whatsappAutomacaoAgendamento.updateMany({
          where: {
            id_empresa: sessao.id_empresa,
            id_lead: lead.id,
            status: { in: ["PENDENTE", "PROCESSANDO"] },
            id_estagio_trigger: { not: estagioEfetivo.id },
          },
          data: { status: "CANCELADO", erro_ultimo: "Lead mudou de estágio via MCP." },
        });
        return atualizado;
      });
      await registrarHistoricoMovimentacao(prisma, {
        idEmpresa: sessao.id_empresa, idLead: lead.id, tipo: "LEAD_MOVER",
        de: lead.estagio.nome, para: estagioEfetivo.nome,
        idUsuario: contexto.id_usuario, origem: contexto.origem ?? "WEB",
      });
      return sucesso({ lead: leadAtualizado, mensagem: mensagemMovimentacao });
    }

    const leadAtualizado = await prisma.lead.update({ where: { id: lead.id }, data: dadosAtualizacao });
    await registrarHistoricoMovimentacao(prisma, {
      idEmpresa: sessao.id_empresa, idLead: lead.id, tipo: "LEAD_MOVER",
      de: lead.estagio.nome, para: estagioEfetivo.nome,
      idUsuario: contexto.id_usuario, origem: contexto.origem ?? "WEB",
    });
    const referenciaEvento = `${lead.id}:${Date.now()}`;
    try {
      await cancelarAgendamentosPorLead({
        idEmpresa: sessao.id_empresa,
        idLead: lead.id,
        idEstagioSaindo: lead.estagio.id,
        motivo: "Lead mudou de estágio",
      });
      await executarAutomacoesLeadStageChanged({
        idEmpresa: sessao.id_empresa,
        lead: { id: lead.id, nome: lead.nome, telefone: lead.telefone },
        estagioAnterior: { id: lead.estagio.id, nome: lead.estagio.nome },
        estagioNovo: { id: estagioEfetivo.id, nome: estagioEfetivo.nome },
        referenciaEvento,
      });
    } catch (erro) {
      console.error("Erro ao executar automacoes WhatsApp para lead:", erro);
    }

    return sucesso({ lead: leadAtualizado, mensagem: mensagemMovimentacao });
  }),
};
