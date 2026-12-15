import { prisma } from "@/lib/prisma";
import {
  podeAprovarLead,
  podeGerenciarRecursoNoPdv,
  whereLeadsPorPerfil,
} from "@/lib/permissoes";
import { sessaoDoContexto } from "@/lib/contexto-operacao";
import type { CasoDeUso } from "@/lib/dominio";
import {
  esquemaAprovarLead,
  esquemaAtualizarLead,
  esquemaCriarLead,
} from "@/lib/validacoes";
import { comErroInterno, esquemaIdLead, falha, sucesso, validarEntrada } from "./compartilhado";
import { registrarHistoricoMovimentacao } from "@/lib/historico-movimentacao";

const esquemaEntradaAtualizarLead = esquemaAtualizarLead.extend(esquemaIdLead.shape);
const esquemaEntradaAprovarLead = esquemaAprovarLead.extend(esquemaIdLead.shape);

export const criarLead: CasoDeUso<unknown, unknown> = {
  executar: (contexto, entrada) => comErroInterno("Erro ao criar lead.", async () => {
    const sessao = sessaoDoContexto(contexto);
    const bruto = typeof entrada === "object" && entrada !== null
      ? entrada as Record<string, unknown>
      : {};
    const idFuncionario = sessao.perfil === "COLABORADOR" ? sessao.id_usuario : bruto.id_funcionario;
    if (sessao.perfil !== "COLABORADOR" && typeof idFuncionario !== "string") {
      return falha("VALIDACAO", "Funcionario obrigatorio.");
    }
    const validacao = validarEntrada(esquemaCriarLead, {
      nome: typeof bruto.nome === "string" ? bruto.nome.trim() : undefined,
      telefone: typeof bruto.telefone === "string" ? bruto.telefone.trim() : undefined,
      valor_consorcio: Number(bruto.valor_consorcio ?? 0),
      id_estagio: bruto.id_estagio,
      id_funcionario: idFuncionario,
    });
    if (!validacao.ok) return validacao;
    const dados = validacao.dados;

    const [estagio, funcionario] = await Promise.all([
      prisma.estagioFunil.findFirst({
        where: { id: dados.id_estagio, id_empresa: sessao.id_empresa },
      }),
      prisma.funcionario.findFirst({
        where: { id: dados.id_funcionario, id_empresa: sessao.id_empresa, ativo: true },
      }),
    ]);
    if (!estagio || !funcionario) return falha("VALIDACAO", "Estagio ou funcionario invalido.");
    if (estagio.tipo === "GANHO") {
      return falha(
        "VALIDACAO",
        "Não é permitido criar leads diretamente no estágio Fechado. O lead deve passar por Pré Aprovação primeiro.",
      );
    }
    if (!podeGerenciarRecursoNoPdv(sessao, funcionario.id_pdv)) {
      return falha("SEM_PERMISSAO", "Sem permissao para atribuir lead a este colaborador.");
    }

    const lead = await prisma.lead.create({
      data: {
        id_empresa: sessao.id_empresa,
        id_estagio: dados.id_estagio,
        id_funcionario: dados.id_funcionario,
        nome: dados.nome,
        telefone: dados.telefone,
        valor_consorcio: dados.valor_consorcio,
        origem: "MANUAL",
      },
    });
    await registrarHistoricoMovimentacao(prisma, {
      idEmpresa: sessao.id_empresa, idLead: lead.id, tipo: "LEAD_CRIAR",
      para: dados.id_estagio, idUsuario: contexto.id_usuario, origem: contexto.origem ?? "WEB",
    });
    return sucesso({ lead });
  }),
};

export const atualizarLead: CasoDeUso<unknown, unknown> = {
  executar: (contexto, entrada) => comErroInterno("Erro ao atualizar lead.", async () => {
    const validacao = validarEntrada(esquemaEntradaAtualizarLead, entrada);
    if (!validacao.ok) return validacao;
    const { id, ...dados } = validacao.dados;
    const sessao = sessaoDoContexto(contexto);
    const whereLeads = sessao.perfil === "COLABORADOR"
      ? { id_empresa: sessao.id_empresa, id_funcionario: sessao.id_usuario }
      : await whereLeadsPorPerfil(sessao);
    const lead = await prisma.lead.findFirst({
      where: { id, ...whereLeads },
      include: {
        estagio: { select: { tipo: true } },
        funcionario: {
          select: {
            id_pdv: true,
            pdv: { select: { id: true, nome: true } },
          },
        },
      },
    });
    if (!lead) return falha("NAO_ENCONTRADO", "Lead nao encontrado.");
    if (sessao.perfil === "GERENTE" && sessao.id_pdv && lead.funcionario.id_pdv !== sessao.id_pdv) {
      return falha("SEM_PERMISSAO", "Voce só pode editar leads do seu PDV.");
    }

    const idFuncionarioDestino = dados.id_funcionario;
    if (
      sessao.perfil === "COLABORADOR" &&
      idFuncionarioDestino !== undefined &&
      idFuncionarioDestino !== sessao.id_usuario
    ) {
      return falha("SEM_PERMISSAO", "Voce só pode manter o lead sob sua responsabilidade.");
    }
    if (idFuncionarioDestino && idFuncionarioDestino !== lead.id_funcionario) {
      const funcionarioDestino = await prisma.funcionario.findFirst({
        where: { id: idFuncionarioDestino, id_empresa: sessao.id_empresa, ativo: true },
        select: { id: true, id_pdv: true },
      });
      if (!funcionarioDestino) return falha("VALIDACAO", "Funcionario invalido.");
      if (sessao.perfil === "GERENTE" && sessao.id_pdv && funcionarioDestino.id_pdv !== sessao.id_pdv) {
        return falha("SEM_PERMISSAO", "Voce só pode transferir para funcionarios do seu PDV.");
      }
    }

    let dataVendaNormalizada: Date | undefined;
    if (dados.data_venda !== undefined) {
      if (sessao.perfil !== "EMPRESA") {
        return falha("SEM_PERMISSAO", "Apenas EMPRESA pode alterar a data da venda.");
      }
      if (lead.estagio.tipo !== "GANHO" || !lead.aprovado_em) {
        return falha("VALIDACAO", "So e permitido alterar data de venda para leads ja vendidos.");
      }
      dataVendaNormalizada = new Date(`${dados.data_venda}T12:00:00.000Z`);
    }

    const atualizado = await prisma.lead.update({
      where: { id: lead.id },
      data: {
        nome: dados.nome,
        observacoes: dados.observacoes,
        telefone: dados.telefone,
        valor_consorcio: dados.valor_consorcio ?? undefined,
        motivo_perda: dados.motivo_perda,
        documento_aprovacao_url: dados.documento_aprovacao_url,
        id_funcionario: idFuncionarioDestino,
        aprovado_em: dataVendaNormalizada,
      },
      include: {
        funcionario: {
          select: {
            id_pdv: true,
            pdv: { select: { id: true, nome: true } },
          },
        },
      },
    });
    const atualizadoComParcelas = await prisma.lead.findUnique({
      where: { id: lead.id },
      select: { _count: { select: { parcelas: true } } },
    });

    return sucesso({
      lead: {
        ...atualizado,
        id_pdv: atualizado.funcionario.id_pdv,
        pdv: atualizado.funcionario.pdv,
        quantidade_parcelas: atualizadoComParcelas?._count.parcelas ?? 0,
      },
    });
  }),
};

export const excluirLead: CasoDeUso<unknown, unknown> = {
  executar: (contexto, entrada) => comErroInterno("Erro ao excluir lead.", async () => {
    if (contexto.perfil === "COLABORADOR") return falha("SEM_PERMISSAO", "Sem permissão.");
    const validacao = validarEntrada(esquemaIdLead, entrada);
    if (!validacao.ok) return validacao;
    const sessao = sessaoDoContexto(contexto);
    const whereLeads = await whereLeadsPorPerfil(sessao);
    const lead = await prisma.lead.findFirst({
      where: { id: validacao.dados.id, ...whereLeads },
      include: { funcionario: { select: { id_pdv: true } } },
    });
    if (!lead) return falha("NAO_ENCONTRADO", "Lead nao encontrado.");
    if (sessao.perfil === "GERENTE" && sessao.id_pdv && lead.funcionario.id_pdv !== sessao.id_pdv) {
      return falha("SEM_PERMISSAO", "Voce só pode excluir leads do seu PDV.");
    }
    await prisma.lead.delete({ where: { id: lead.id } });
    return sucesso({ sucesso: true });
  }),
};

export const aprovarLead: CasoDeUso<unknown, unknown> = {
  executar: (contexto, entrada) => comErroInterno("Erro ao aprovar lead.", async () => {
    const sessao = sessaoDoContexto(contexto);
    if (!podeAprovarLead(sessao)) {
      return falha("SEM_PERMISSAO", "Apenas ADMIN da empresa pode aprovar leads.");
    }
    const validacao = validarEntrada(esquemaEntradaAprovarLead, entrada);
    if (!validacao.ok) return validacao;
    const { id, ...dados } = validacao.dados;
    const dataAprovacao = dados.data_aprovacao
      ? new Date(`${dados.data_aprovacao}T12:00:00.000Z`)
      : new Date();
    const lead = await prisma.lead.findFirst({
      where: { id, id_empresa: sessao.id_empresa },
      include: {
        funcionario: { select: { id_pdv: true } },
        estagio: { select: { id: true, nome: true, tipo: true } },
      },
    });
    if (!lead) return falha("NAO_ENCONTRADO", "Lead nao encontrado.");
    if (!podeGerenciarRecursoNoPdv(sessao, lead.funcionario?.id_pdv ?? null)) {
      return falha("SEM_PERMISSAO", "Sem permissao para aprovar lead de outro PDV.");
    }
    if (lead.estagio.nome !== "Pré Aprovação") {
      return falha("VALIDACAO", "Lead precisa estar no estagio 'Pré Aprovação' para ser aprovado.");
    }
    if (!lead.documento_aprovacao_url) {
      return falha("VALIDACAO", "Lead precisa ter documento de aprovação antes de ser aprovado.");
    }
    if (lead.aprovado_em) return sucesso({ lead, mensagem: "Lead já foi aprovado." });

    const idsResponsaveis = [dados.gestor_id, dados.consultor_id].filter((id): id is string => Boolean(id));
    if (idsResponsaveis.length > 0) {
      const responsaveisValidos = await prisma.funcionario.count({
        where: {
          id: { in: idsResponsaveis },
          id_empresa: sessao.id_empresa,
          ativo: true,
          id_pdv: lead.funcionario?.id_pdv,
        },
      });
      if (responsaveisValidos !== idsResponsaveis.length) {
        return falha("VALIDACAO", "Gestor ou consultor invalido para o PDV do lead.");
      }
    }

    const leadAtualizado = await prisma.lead.update({
      where: { id: lead.id },
      data: {
        aprovado_em: dataAprovacao,
        aprovado_por: sessao.id_usuario,
        gestor_id: dados.gestor_id ?? null,
        consultor_id: dados.consultor_id ?? null,
      },
    });
    await registrarHistoricoMovimentacao(prisma, {
      idEmpresa: sessao.id_empresa, idLead: lead.id, tipo: "LEAD_APROVAR",
      para: dados.data_aprovacao ?? "aprovado",
      idUsuario: contexto.id_usuario, origem: contexto.origem ?? "WEB",
    });
    return sucesso({ lead: leadAtualizado });
  }),
};
