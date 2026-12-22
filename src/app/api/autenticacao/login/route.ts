import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { criarTokenSessao, definirCookieSessao, perfilPorCargo } from "@/lib/autenticacao";
import { Perfil } from "@/lib/tipos";
import { esquemaLogin, mensagemErroValidacao } from "@/lib/validacoes";

type CorpoLogin = {
  email?: string;
  senha?: string;
};

export async function POST(request: Request) {
  const body = (await request.json()) as CorpoLogin;
  const validacao = esquemaLogin.safeParse(body);

  if (!validacao.success) {
    return NextResponse.json({ erro: mensagemErroValidacao(validacao.error) }, { status: 400 });
  }

  const isSecure = request.headers.get("x-forwarded-proto") === "https";

  const email = validacao.data.email.trim().toLowerCase();
  const senha = validacao.data.senha;

  const empresa = await prisma.empresa.findUnique({ where: { email } });

  if (empresa) {
    const senhaCorreta = await bcrypt.compare(senha, empresa.senha_hash);
    if (!senhaCorreta) {
      return NextResponse.json({ erro: "Credenciais invalidas." }, { status: 401 });
    }

    const token = await criarTokenSessao({
      id_usuario: empresa.id,
      id_empresa: empresa.id,
      perfil: "EMPRESA",
      id_pdv: null,
    });

    const resposta = NextResponse.json({ ok: true, perfil: "EMPRESA" satisfies Perfil });
    definirCookieSessao(resposta, token, isSecure);
    return resposta;
  }

  const funcionario = await prisma.funcionario.findUnique({ where: { email } });

  if (!funcionario || !funcionario.ativo) {
    return NextResponse.json({ erro: "Credenciais invalidas." }, { status: 401 });
  }

  const senhaCorreta = await bcrypt.compare(senha, funcionario.senha_hash);
  if (!senhaCorreta) {
    return NextResponse.json({ erro: "Credenciais invalidas." }, { status: 401 });
  }

  const perfilFuncionario = perfilPorCargo(funcionario.cargo);
  if (!perfilFuncionario) {
    return NextResponse.json({ erro: "Credenciais invalidas." }, { status: 401 });
  }

  const token = await criarTokenSessao({
    id_usuario: funcionario.id,
    id_empresa: funcionario.id_empresa,
    perfil: perfilFuncionario,
    id_pdv: funcionario.id_pdv,
  });

  const resposta = NextResponse.json({ ok: true, perfil: perfilFuncionario });
  definirCookieSessao(resposta, token, isSecure);
  return resposta;
}
