import { contextoWebDaSessao } from "@/lib/contexto-operacao";
import type { TitularOperacao } from "@/lib/dominio";
import { prisma } from "@/lib/prisma";
import type { SessaoToken } from "@/lib/tipos";

export type IdentidadeAtual = {
  titular: TitularOperacao;
  sessao: SessaoToken;
};

export function sessaoDoFuncionario(funcionario: {
  id: string;
  id_empresa: string;
  cargo: string;
  id_pdv: string | null;
}): SessaoToken {
  return {
    id_usuario: funcionario.id,
    id_empresa: funcionario.id_empresa,
    perfil:
      funcionario.cargo === "ADMINISTRADOR"
        ? "EMPRESA"
        : funcionario.cargo === "GERENTE"
          ? "GERENTE"
          : "COLABORADOR",
    id_pdv: funcionario.id_pdv,
  };
}

/** Revalida a identidade sem reutilizar cargo ou PDV antigos do cookie. */
export async function resolverTitularSessao(
  sessao: SessaoToken,
): Promise<IdentidadeAtual | null> {
  const funcionario = await prisma.funcionario.findFirst({
    where: { id: sessao.id_usuario, id_empresa: sessao.id_empresa, ativo: true },
    select: { id: true, id_empresa: true, cargo: true, id_pdv: true },
  });

  if (funcionario) {
    return {
      titular: { id: funcionario.id, tipo: "FUNCIONARIO" },
      sessao: sessaoDoFuncionario(funcionario),
    };
  }

  if (sessao.perfil !== "EMPRESA") return null;

  const empresa = await prisma.empresa.findFirst({
    where: { id: sessao.id_usuario, AND: { id: sessao.id_empresa } },
    select: { id: true },
  });
  if (!empresa) return null;

  return {
    titular: { id: empresa.id, tipo: "CONTA_EMPRESA" },
    sessao: {
      id_usuario: empresa.id,
      id_empresa: empresa.id,
      perfil: "EMPRESA",
      id_pdv: null,
    },
  };
}

export async function contextoWebAtual(
  sessao: SessaoToken,
  correlationId?: Parameters<typeof contextoWebDaSessao>[2],
) {
  const identidade = await resolverTitularSessao(sessao);
  if (!identidade) return null;
  return contextoWebDaSessao(
    identidade.sessao,
    identidade.titular,
    correlationId,
  );
}
