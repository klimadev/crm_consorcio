import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { NOME_COOKIE_SESSAO } from "@/lib/sessao-cookie";
import { SessaoToken } from "@/lib/tipos";

export type DadosUsuarioLogado = {
  id: string;
  nome: string;
  email: string;
  cargo: string;
  nomeEmpresa: string;
};

const LABEL_PERFIL_USUARIO: Record<SessaoToken["perfil"], string> = {
  EMPRESA: "Administrador",
  GERENTE: "Gerente",
  COLABORADOR: "Colaborador",
  ADMINISTRADOR_FINANCEIRO: "Administrador Financeiro",
};

export const PERFIS_POR_CARGO: Record<string, SessaoToken["perfil"]> = {
  ADMINISTRADOR: "EMPRESA",
  GERENTE: "GERENTE",
  COLABORADOR: "COLABORADOR",
  ADMINISTRADOR_FINANCEIRO: "ADMINISTRADOR_FINANCEIRO",
};

export function perfilPorCargo(cargo: string): SessaoToken["perfil"] | null {
  return PERFIS_POR_CARGO[cargo] ?? null;
}

export { NOME_COOKIE_SESSAO };

const segredo = new TextEncoder().encode(
  process.env.JWT_SECRET ?? "segredo-dev-trocar-em-producao",
);

export async function criarTokenSessao(sessao: SessaoToken) {
  return new SignJWT(sessao)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(segredo);
}

export async function validarTokenSessao(token: string) {
  try {
    const { payload } = await jwtVerify(token, segredo);
    return payload as SessaoToken;
  } catch {
    return null;
  }
}
/**
 * Sincroniza a sessao do JWT com os dados atuais do banco.
 * O id_pdv e o cargo sao gravados no token somente no login; se mudarem
 * depois, o cookie fica desatualizado. Esta funcao garante que as rotas
 * API e as paginas sempre vejam o vinculo ao PDV vigente.
 */
async function sincronizarSessaoComBanco(sessao: SessaoToken): Promise<SessaoToken | null> {
  // EMPRESA (administrador) nao tem id_pdv; nao consulta funcionario.
  if (sessao.perfil === "EMPRESA") {
    return sessao;
  }

  const funcionario = await prisma.funcionario.findUnique({
    where: { id: sessao.id_usuario },
    select: { id_pdv: true, cargo: true, ativo: true },
  });

  if (!funcionario || !funcionario.ativo) {
    return null;
  }

  const perfil = perfilPorCargo(funcionario.cargo);
  if (!perfil) {
    return null;
  }

  return {
    ...sessao,
    id_pdv: funcionario.id_pdv,
    perfil,
  };
}

export function definirCookieSessao(resposta: NextResponse, token: string, secure = false) {
  resposta.cookies.set(NOME_COOKIE_SESSAO, token, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export function limparCookieSessao(resposta: NextResponse, secure = false) {
  resposta.cookies.set(NOME_COOKIE_SESSAO, "", {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    expires: new Date(0),
  });
}

export async function obterSessaoNoServidor() {
  const cookieStore = await cookies();
  const token = cookieStore.get(NOME_COOKIE_SESSAO)?.value;
  if (!token) {
    return null;
  }

  const sessao = await validarTokenSessao(token);
  if (!sessao) {
    return null;
  }

  return sincronizarSessaoComBanco(sessao);
}

export async function obterSessaoNaRequest(request: NextRequest) {
  const token = request.cookies.get(NOME_COOKIE_SESSAO)?.value;
  if (!token) {
    return null;
  }

  const sessao = await validarTokenSessao(token);
  if (!sessao) {
    return null;
  }

  return sincronizarSessaoComBanco(sessao);
}

export async function obterDadosUsuarioLogado(
  sessao: SessaoToken,
): Promise<DadosUsuarioLogado | null> {
  try {
    if (sessao.perfil === "EMPRESA") {
      const funcionario = await prisma.funcionario.findUnique({
        where: { id: sessao.id_usuario },
        include: { empresa: true },
      });

      if (funcionario) {
        return {
          id: funcionario.id,
          nome: funcionario.nome,
          email: funcionario.email,
          cargo: LABEL_PERFIL_USUARIO.EMPRESA,
          nomeEmpresa: funcionario.empresa.nome,
        };
      }

      const empresa = await prisma.empresa.findUnique({
        where: { id: sessao.id_usuario },
      });

      if (!empresa) {
        return null;
      }

      return {
        id: empresa.id,
        nome: empresa.nome,
        email: empresa.email,
        cargo: LABEL_PERFIL_USUARIO.EMPRESA,
        nomeEmpresa: empresa.nome,
      };
    }

    const funcionario = await prisma.funcionario.findUnique({
      where: { id: sessao.id_usuario },
      include: { empresa: true },
    });

    if (!funcionario) {
      return null;
    }

    return {
      id: funcionario.id,
      nome: funcionario.nome,
      email: funcionario.email,
      cargo: LABEL_PERFIL_USUARIO[sessao.perfil],
      nomeEmpresa: funcionario.empresa.nome,
    };
  } catch {
    return null;
  }
}
