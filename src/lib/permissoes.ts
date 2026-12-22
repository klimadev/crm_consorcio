import { NextRequest, NextResponse } from "next/server";
import { obterSessaoNaRequest } from "@/lib/autenticacao";
import { SessaoToken } from "@/lib/tipos";
import { prisma } from "@/lib/prisma";

function isAdmin(sessao: SessaoToken) {
  return sessao.perfil === "EMPRESA";
}

export async function exigirSessao(request: NextRequest): Promise<
  | { sessao: SessaoToken; erro: null }
  | { sessao: null; erro: NextResponse<{ erro: string }> }
> {
  const sessao = await obterSessaoNaRequest(request);
  if (!sessao) {
    return {
      sessao: null,
      erro: NextResponse.json({ erro: "Não autenticado." }, { status: 401 }),
    };
  }

  return { sessao, erro: null };
}

export function podeGerenciarEmpresa(sessao: SessaoToken) {
  return isAdmin(sessao);
}

export function podeAdicionarFuncionario(sessao: SessaoToken) {
  // EMPRESA pode adicionar qualquer funcionário em qualquer PDV
  if (sessao.perfil === "EMPRESA") {
    return { pode: true, idPdvPermitido: null };
  }
  // GERENTE pode adicionar apenas COLABORADOR no próprio PDV
  if (sessao.perfil === "GERENTE" && sessao.id_pdv) {
    return { pode: true, idPdvPermitido: sessao.id_pdv };
  }
  return { pode: false, idPdvPermitido: null };
}

export function podeVerEquipe(sessao: SessaoToken) {
  return sessao.perfil === "EMPRESA" || sessao.perfil === "GERENTE";
}

export function podeEditarEquipe(sessao: SessaoToken) {
  // EMPRESA pode editar qualquer funcionário
  if (sessao.perfil === "EMPRESA") {
    return true;
  }
  // GERENTE pode editar (mas a API deve validar o PDV)
  if (sessao.perfil === "GERENTE" && sessao.id_pdv) {
    return true;
  }
  return false;
}

export function podeInativarComReatribuicao(sessao: SessaoToken) {
  // EMPRESA pode inativar qualquer funcionário
  if (sessao.perfil === "EMPRESA") {
    return true;
  }
  // GERENTE pode inativar apenas funcionários do próprio PDV (validação adicional na API)
  if (sessao.perfil === "GERENTE" && sessao.id_pdv) {
    return true;
  }
  return false;
}

export function podeExecutarAcoesEmLote(sessao: SessaoToken) {
  return sessao.perfil === "EMPRESA" || (sessao.perfil === "GERENTE" && Boolean(sessao.id_pdv));
}

export function podeAprovarLead(sessao: SessaoToken) {
  return isAdmin(sessao);
}

export function podeAcessarPainelMetas(sessao: SessaoToken) {
  return isAdmin(sessao) || sessao.perfil === "GERENTE";
}

export function podeAcessarMinhasMetas(sessao: SessaoToken) {
  return sessao.perfil === "COLABORADOR";
}

export function podeDefinirMetaGlobal(sessao: SessaoToken) {
  return isAdmin(sessao);
}

export function podeGerenciarMetaDoPdv(sessao: SessaoToken, idPdvAlvo: string) {
  if (isAdmin(sessao)) {
    return true;
  }

  return sessao.perfil === "GERENTE" && Boolean(sessao.id_pdv) && sessao.id_pdv === idPdvAlvo;
}

export async function podeGerenciarMetaIndividual(sessao: SessaoToken, idFuncionarioAlvo: string) {
  if (isAdmin(sessao)) {
    return true;
  }

  if (sessao.perfil !== "GERENTE" || !sessao.id_pdv) {
    return false;
  }

  const funcionario = await prisma.funcionario.findFirst({
    where: {
      id: idFuncionarioAlvo,
      id_empresa: sessao.id_empresa,
      id_pdv: sessao.id_pdv,
    },
    select: { id: true },
  });

  return Boolean(funcionario);
}

export function podeVerMetaDeOutros(sessao: SessaoToken) {
  return sessao.perfil === "EMPRESA" || sessao.perfil === "GERENTE";
}

export function podeAcessarRecebimentos(sessao: SessaoToken) {
  return sessao.perfil === "EMPRESA" || sessao.perfil === "ADMINISTRADOR_FINANCEIRO";
}

/**
 * Perfis que podem gerar/excluir plano e cancelar/reabrir parcela.
 * ADMINISTRADOR_FINANCEIRO só lista, paga e atualiza parcelas pontuais.
 */
export function podeModificarPlanoParcelas(sessao: SessaoToken) {
  return sessao.perfil !== "ADMINISTRADOR_FINANCEIRO";
}

export function podeVerValoresAbsolutosMetas(sessao: SessaoToken) {
  return isAdmin(sessao) || sessao.perfil === "GERENTE";
}

export function podeGerenciarRecursoNoPdv(sessao: SessaoToken, idPdvRecurso?: string | null) {
  if (sessao.perfil === "EMPRESA" || sessao.perfil === "COLABORADOR") {
    return true;
  }

  if (sessao.perfil !== "GERENTE") {
    return false;
  }

  if (!sessao.id_pdv || !idPdvRecurso) {
    return false;
  }

  return sessao.id_pdv === idPdvRecurso;
}

export function podeAdicionarColaboradorNoPdv(
  sessao: SessaoToken,
  cargo: string,
  idPdv: string,
) {
  if (sessao.perfil === "EMPRESA") {
    return true;
  }

  if (sessao.perfil !== "GERENTE") {
    return false;
  }

  return cargo === "COLABORADOR" && Boolean(sessao.id_pdv) && sessao.id_pdv === idPdv;
}

export function podeEditarFuncionarioNoPdv(
  sessao: SessaoToken,
  idPdvFuncionario: string,
  cargoFuncionario: string,
  cargoNovo: string,
  idPdvNovo: string,
) {
  if (sessao.perfil === "EMPRESA") {
    return true;
  }

  if (sessao.perfil !== "GERENTE") {
    return false;
  }

  if (!sessao.id_pdv || sessao.id_pdv !== idPdvFuncionario) {
    return false;
  }

  if (cargoFuncionario !== "COLABORADOR") {
    return false;
  }

  return cargoNovo === "COLABORADOR" && idPdvNovo === idPdvFuncionario;
}

export function podeVerAuditoriaEquipe(sessao: SessaoToken) {
  return sessao.perfil === "EMPRESA" || sessao.perfil === "GERENTE";
}

export function respostaSemPermissao() {
  return NextResponse.json({ erro: "Sem permissão." }, { status: 403 });
}

export async function whereLeadsPorPerfil(sessao: SessaoToken) {
  // COLABORADOR: sees own leads + leads with pending transfer to them
  if (sessao.perfil === "COLABORADOR") {
    const transferencias = await prisma.transferenciaLead.findMany({
      where: {
        id_funcionario_destino: sessao.id_usuario,
        status: "PENDENTE",
      },
      select: { id_lead: true },
    });
    const idsLeadsTransferidos = transferencias.map((t) => t.id_lead);

    const or: Record<string, unknown>[] = [
      { id_funcionario: sessao.id_usuario },
    ];

    if (idsLeadsTransferidos.length > 0) {
      or.push({ id: { in: idsLeadsTransferidos } });
    }

    return {
      id_empresa: sessao.id_empresa,
      OR: or,
    };
  }

  // GERENTE: sees leads from their PDV only
  if (sessao.perfil === "GERENTE" && sessao.id_pdv) {
    const funcionariosDoPdv = await prisma.funcionario.findMany({
      where: { id_pdv: sessao.id_pdv },
      select: { id: true },
    });
    const idsFuncionarios = funcionariosDoPdv.map((f) => f.id);

    return {
      id_empresa: sessao.id_empresa,
      id_funcionario: { in: idsFuncionarios },
    };
  }

  // GERENTE sem PDV não possui escopo de leads; nunca usar o fallback de EMPRESA.
  if (sessao.perfil === "GERENTE") {
    return {
      id_empresa: sessao.id_empresa,
      id_funcionario: { in: [] },
    };
  }

  // ADMINISTRADOR_FINANCEIRO não tem escopo de leads; falha fechada.
  if (sessao.perfil === "ADMINISTRADOR_FINANCEIRO") {
    return {
      id_empresa: sessao.id_empresa,
      id: { in: [] },
    };
  }

  // EMPRESA: sees all company leads
  return { id_empresa: sessao.id_empresa };
}
