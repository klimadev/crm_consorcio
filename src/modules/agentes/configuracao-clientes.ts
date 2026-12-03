export type ClienteMcp = "claude-code" | "cursor" | "generico";

export type BlocoCopiavel = {
  rotulo: string;
  comando: string;
  descricao?: string;
};

export type ConfiguracaoClienteMcp = {
  instrucoes: string;
  blocosCopiaveis: BlocoCopiavel[];
};

export function gerarEndpointMcp(origem: string): string {
  const candidata = origem || (typeof window !== "undefined" ? window.location.origin : "");
  try {
    return `${new URL(candidata).origin}/api/mcp`;
  } catch {
    return "";
  }
}

function comandoCurl({
  endpoint,
  agenteId,
  body,
  metodo = "POST",
  sessao = false,
}: {
  endpoint: string;
  agenteId?: string;
  body?: string;
  metodo?: "POST" | "DELETE";
  sessao?: boolean;
}) {
  return [
    `curl -X ${metodo} "${endpoint}"`,
    body ? `-H "Content-Type: application/json"` : "",
    metodo === "POST" ? `-H "Accept: application/json, text/event-stream"` : "",
    `-H "Authorization: Bearer $CRM_API_KEY"`,
    agenteId ? `-H "X-MCP-Agent-ID: ${agenteId}"` : "",
    sessao ? `-H "Mcp-Session-Id: $MCP_SESSION_ID"` : "",
    body ? `-d '${body.replaceAll("'", "'\\''")}'` : "",
  ].filter(Boolean).join(" \\\n  ");
}

export function gerarConfiguracaoCliente(
  cliente: ClienteMcp,
  parametros: { endpoint: string; agenteId?: string },
): ConfiguracaoClienteMcp {
  const { endpoint, agenteId } = parametros;
  const headerAgente = agenteId ? `X-MCP-Agent-ID: ${agenteId}` : "";

  if (cliente === "claude-code") {
    const comandoAdd = [
      `claude mcp add --transport http crm-consorcio "$CRM_MCP_URL"`,
      `--header "Authorization: Bearer $CRM_API_KEY"`,
      agenteId ? `--header "${headerAgente}"` : "",
    ].filter(Boolean).join(" \\\n  ");
    return {
      instrucoes: "No terminal, prepare as variáveis sem gravar a chave em um arquivo. Depois adicione o servidor e verifique a conexão.",
      blocosCopiaveis: [
        {
          rotulo: "1. Preparar endpoint e credencial",
          comando: `export CRM_MCP_URL="${endpoint}"\nread -rsp "Cole sua API key e pressione Enter: " CRM_API_KEY; echo\nexport CRM_API_KEY`,
          descricao: "A leitura silenciosa evita deixar a chave no histórico do terminal.",
        },
        {
          rotulo: "2. Adicionar servidor MCP",
          comando: comandoAdd,
          descricao: "Adiciona o CRM usando as variáveis preparadas acima.",
        },
        {
          rotulo: "3. Verificar conexão",
          comando: "claude mcp get crm-consorcio\nclaude mcp list",
          descricao: "Confirme que o servidor aparece como conectado; apenas adicionar a configuração não prova a conexão.",
        },
      ],
    };
  }

  if (cliente === "cursor") {
    const headers: Record<string, string> = { Authorization: "Bearer ${env:CRM_API_KEY}" };
    if (agenteId) headers["X-MCP-Agent-ID"] = agenteId;
    return {
      instrucoes: "Use ~/.cursor/mcp.json para todos os projetos ou .cursor/mcp.json em um projeto. Defina CRM_API_KEY no ambiente em que o Cursor executa e recarregue o cliente. Não salve o segredo literal em um arquivo versionado.",
      blocosCopiaveis: [
        {
          rotulo: "1. Definir credencial no ambiente",
          comando: `read -rsp "Cole sua API key e pressione Enter: " CRM_API_KEY; echo\nexport CRM_API_KEY`,
          descricao: "Se iniciar o Cursor pelo terminal, use este mesmo shell. No aplicativo gráfico, configure a variável no ambiente do sistema sem salvá-la no JSON.",
        },
        {
          rotulo: "2. Configuração MCP do Cursor",
          comando: JSON.stringify({ mcpServers: { "crm-consorcio": { url: endpoint, headers } } }, null, 2),
          descricao: "Revise o servidor em Settings → MCP e confirme que as tools foram carregadas.",
        },
      ],
    };
  }

  const init = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "crm-web", version: "1.0.0" },
    },
  }, null, 2);
  const initialized = JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized", params: {} }, null, 2);
  const toolsList = JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }, null, 2);

  return {
    instrucoes: "Use Streamable HTTP com JSON-RPC 2.0 no mesmo endpoint. Defina CRM_API_KEY localmente e preserve o Mcp-Session-Id retornado pelo initialize.",
    blocosCopiaveis: [
      {
        rotulo: "1. Inicializar sessão",
        comando: comandoCurl({ endpoint, agenteId, body: init }),
        descricao: "Guarde o header Mcp-Session-Id da resposta em MCP_SESSION_ID.",
      },
      {
        rotulo: "2. Confirmar inicialização",
        comando: comandoCurl({ endpoint, agenteId, body: initialized, sessao: true }),
        descricao: "Envie a notificação antes de listar ou chamar tools.",
      },
      {
        rotulo: "3. Listar ações disponíveis",
        comando: comandoCurl({ endpoint, agenteId, body: toolsList, sessao: true }),
        descricao: "As tools ficam em result.tools; nenhuma ação é executada neste passo.",
      },
      {
        rotulo: "4. Encerrar sessão",
        comando: comandoCurl({ endpoint, agenteId, metodo: "DELETE", sessao: true }),
        descricao: "Encerra a sessão de teste no servidor.",
      },
    ],
  };
}
