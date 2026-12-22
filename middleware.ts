import { NextRequest, NextResponse } from "next/server";
import { NOME_COOKIE_SESSAO } from "@/lib/sessao-cookie";

const rotasProtegidas = ["/resumo", "/kanban", "/equipe", "/configs", "/api/upload"];

export function middleware(request: NextRequest) {
  const rotaProtegida = rotasProtegidas.some((rota) => request.nextUrl.pathname.startsWith(rota));

  const headers = new Headers(request.headers);
  headers.set("x-caminho-atual", request.nextUrl.pathname);

  if (!rotaProtegida) {
    return NextResponse.next({ request: { headers } });
  }

  const token = request.cookies.get(NOME_COOKIE_SESSAO)?.value;
  if (!token) {
    const url = new URL("/login", request.url);
    return NextResponse.redirect(url);
  }

  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: [
    "/resumo/:path*",
    "/kanban/:path*",
    "/equipe/:path*",
    "/configs/:path*",
    "/api/upload/:path*",
    "/agentes/:path*",
    "/recebimentos/:path*",
    "/recebimentos-2/:path*",
    "/laboratorio/:path*",
    "/whatsapp/:path*",
    "/chat/:path*",
    "/minhas-metas/:path*",
    "/produtos/:path*",
  ],
};
