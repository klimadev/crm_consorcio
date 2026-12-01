import { ModuloAgentes } from "@/modules/agentes";
import { obterSessaoNoServidor } from "@/lib/autenticacao";

export default async function PaginaAgentes() {
  const sessao = await obterSessaoNoServidor();
  if (!sessao) return null;
  return <ModuloAgentes perfil={sessao.perfil} />;
}
