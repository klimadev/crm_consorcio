import { ModuloAgentes } from "@/modules/agentes";
import { obterSessaoNoServidor } from "@/lib/autenticacao";
import { obterConfiguracaoMcp } from "@/lib/mcp/configuracao";

export default async function PaginaAgentes() {
  const sessao = await obterSessaoNoServidor();
  if (!sessao) return null;
  const configuracao = obterConfiguracaoMcp(process.env);
  const statusMcp = { enabled: configuracao.enabled, mode: configuracao.mode };
  return <ModuloAgentes perfil={sessao.perfil} statusMcp={statusMcp} />;
}
