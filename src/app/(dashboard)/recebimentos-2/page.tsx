import { redirect } from "next/navigation";
import { AccessDeniedCard } from "@/components/shared/access-denied-card";
import { obterSessaoNoServidor } from "@/lib/autenticacao";
import { ModuloRecebimentos2 } from "@/modules/recebimentos-2";
import { podeAcessarRecebimentos } from "@/lib/permissoes";

export default async function PaginaRecebimentos2() {
  const sessao = await obterSessaoNoServidor();

  if (!sessao) {
    redirect("/login");
  }

  if (!podeAcessarRecebimentos(sessao)) {
    return (
      <AccessDeniedCard
        title="Sem permissão para acessar Recebimentos 2"
        description="Este módulo é exclusivo do administrador da empresa. Gerentes continuam com acesso às parcelas pelo painel do lead no Kanban."
      />
    );
  }

  return <ModuloRecebimentos2 />;
}
