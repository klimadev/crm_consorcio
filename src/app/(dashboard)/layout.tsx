import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { SidebarPrincipal } from "@/components/sidebar-principal";
import { ProvidersWrapper } from "@/components/providers-wrapper";
import { DashboardErrorBoundary } from "@/components/dashboard-error-boundary";
import {
  obterDadosUsuarioLogado,
  obterSessaoNoServidor,
} from "@/lib/autenticacao";

export default async function LayoutDashboard({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const sessao = await obterSessaoNoServidor();

  if (!sessao) {
    redirect("/login");
  }

  if (sessao.perfil === "ADMINISTRADOR_FINANCEIRO") {
    const caminhoAtual = (await headers()).get("x-caminho-atual") ?? "";
    const emRecebimentos = caminhoAtual.startsWith("/recebimentos");
    if (!emRecebimentos) {
      redirect("/recebimentos");
    }
  }

  const dadosUsuario = await obterDadosUsuarioLogado(sessao);

  return (
    <ProvidersWrapper sessao={sessao}>
      <div className="min-h-screen bg-background lg:flex">
        <SidebarPrincipal sessao={sessao} dadosUsuario={dadosUsuario} />
        <main className="flex min-w-0 flex-1 flex-col px-4 pb-4 pt-16 lg:px-4 lg:py-3 xl:px-5">
          <DashboardErrorBoundary>
            {children}
          </DashboardErrorBoundary>
        </main>
      </div>
    </ProvidersWrapper>
  );
}
