import type { DefinicaoToolMcp } from "@/lib/mcp/catalogo";
import type { Perfil } from "@/lib/tipos";

export type ModoMcp = "shadow" | "read" | "approved_write" | "full_write";
export type AutonomiaMcp = "AUTONOMA" | "APROVAR";

export type ConfiguracaoMcp = {
  enabled: boolean;
  mode: ModoMcp;
  toolsEnabled: Set<string>;
};

export type DecisaoExecucaoMcp =
  | { permitido: true; exigeAprovacao: false }
  | {
      permitido: false;
      motivo:
        | "MCP_DISABLED"
        | "TOOL_NOT_FOUND"
        | "SEM_PERMISSAO"
        | "SHADOW_ONLY"
        | "READ_ONLY_MODE"
        | "APROVACAO_NECESSARIA";
    };

const MODOS = new Set<ModoMcp>(["shadow", "read", "approved_write", "full_write"]);

export function obterConfiguracaoMcp(
  ambiente: NodeJS.ProcessEnv,
): ConfiguracaoMcp {
  const modo = ambiente.MCP_MODE as ModoMcp | undefined;

  return {
    enabled: ambiente.MCP_ENABLED === "true",
    mode: modo && MODOS.has(modo) ? modo : "shadow",
    toolsEnabled: new Set(
      (ambiente.MCP_TOOLS_ENABLED ?? "")
        .split(",")
        .map((nome) => nome.trim())
        .filter(Boolean),
    ),
  };
}

export function avaliarExecucaoTool({
  configuracao,
  tool,
  perfil,
  toolsDoAgente,
}: {
  configuracao: ConfiguracaoMcp;
  tool: DefinicaoToolMcp;
  perfil: Perfil;
  toolsDoAgente: Set<string>;
}): DecisaoExecucaoMcp {
  if (!configuracao.enabled) return { permitido: false, motivo: "MCP_DISABLED" };
  if (!configuracao.toolsEnabled.has(tool.nome) || !toolsDoAgente.has(tool.nome)) {
    return { permitido: false, motivo: "TOOL_NOT_FOUND" };
  }
  if (!tool.perfisPermitidos.includes(perfil)) {
    return { permitido: false, motivo: "SEM_PERMISSAO" };
  }
  if (configuracao.mode === "shadow") {
    return { permitido: false, motivo: "SHADOW_ONLY" };
  }

  const leitura = tool.categoria === "read";
  if (configuracao.mode === "read" && !leitura) {
    return { permitido: false, motivo: "READ_ONLY_MODE" };
  }

  return { permitido: true, exigeAprovacao: false };
}
