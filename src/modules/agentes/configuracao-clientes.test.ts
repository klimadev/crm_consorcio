import { describe, expect, it, vi, beforeEach } from "vitest";
import { gerarConfiguracaoCliente, gerarEndpointMcp } from "./configuracao-clientes";

const ENDPOINT_BASE = "https://crm.exemplo.com/api/mcp";
const AGENTE_ID = "agente-abc-123";

function mockWindowLocation(origin: string) {
  vi.stubGlobal("window", { location: { origin } });
}

describe("configuracao-clientes", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  describe("gerarEndpointMcp", () => {
    it("gera endpoint absoluto a partir de window.location.origin", () => {
      mockWindowLocation("https://meu-crm.com.br");
      expect(gerarEndpointMcp("")).toBe("https://meu-crm.com.br/api/mcp");
    });

    it("gera endpoint a partir de origem com path", () => {
      expect(gerarEndpointMcp("https://crm.exemplo.com/algum/path")).toBe("https://crm.exemplo.com/api/mcp");
    });

    it("mantém endpoint já absoluto quando informado", () => {
      expect(gerarEndpointMcp("https://outro.com/api/mcp")).toBe("https://outro.com/api/mcp");
    });

    it("remove barra final duplicada", () => {
      mockWindowLocation("https://crm.com/");
      expect(gerarEndpointMcp("")).toBe("https://crm.com/api/mcp");
    });

    it("retorna string vazia sem origem nem window", () => {
      vi.unstubAllGlobals();
      expect(gerarEndpointMcp("")).toBe("");
    });
  });

  describe("gerarConfiguracaoCliente", () => {
    const parametrosBase = { endpoint: ENDPOINT_BASE, agenteId: AGENTE_ID };
    const parametrosSemAgente = { endpoint: ENDPOINT_BASE };

    it("claude-code: usa variáveis de ambiente CRM_MCP_URL e CRM_API_KEY, inclui X-MCP-Agent-ID quando informado", () => {
      const cfg = gerarConfiguracaoCliente("claude-code", parametrosBase);
      expect(cfg.blocosCopiaveis[0].comando).toContain(`export CRM_MCP_URL="${ENDPOINT_BASE}"`);
      expect(cfg.blocosCopiaveis[0].comando).toContain("read -rsp");
      expect(cfg.blocosCopiaveis[1].comando).toContain('claude mcp add --transport http crm-consorcio "$CRM_MCP_URL"');
      expect(cfg.blocosCopiaveis[1].comando).toContain('--header "Authorization: Bearer $CRM_API_KEY"');
      expect(cfg.blocosCopiaveis[1].comando).toContain(`--header "X-MCP-Agent-ID: ${AGENTE_ID}"`);
      expect(cfg.blocosCopiaveis[2].comando).toContain("claude mcp get crm-consorcio");
      expect(cfg.blocosCopiaveis[2].comando).toContain("claude mcp list");
    });

    it("claude-code: omite X-MCP-Agent-ID quando não informado", () => {
      const cfg = gerarConfiguracaoCliente("claude-code", parametrosSemAgente);
      expect(cfg.blocosCopiaveis[1].comando).not.toContain("X-MCP-Agent-ID");
      expect(cfg.blocosCopiaveis[1].comando).toContain("$CRM_API_KEY");
    });

    it("claude-code: NÃO recebe nem insere segredo literal", () => {
      const cfg = gerarConfiguracaoCliente("claude-code", parametrosBase);
      const comandos = cfg.blocosCopiaveis.map((bloco) => bloco.comando).join("\n");
      expect(comandos).not.toContain("sk_test");
      expect(comandos).not.toContain("sk_live");
      expect(comandos).toContain("$CRM_API_KEY");
    });

    it("cursor: gera JSON com mcpServers, url e headers (sem transport)", () => {
      const cfg = gerarConfiguracaoCliente("cursor", parametrosBase);
      expect(cfg.blocosCopiaveis[0].comando).toContain("read -rsp");
      const bloco = cfg.blocosCopiaveis[1].comando;
      expect(bloco).toContain('"mcpServers"');
      expect(bloco).toContain('"crm-consorcio"');
      expect(bloco).toContain(`"url": "${ENDPOINT_BASE}"`);
      expect(bloco).toContain('"Authorization": "Bearer ${env:CRM_API_KEY}"');
      expect(bloco).toContain(`"X-MCP-Agent-ID": "${AGENTE_ID}"`);
      expect(bloco).not.toContain("transport");
    });

    it("cursor: omite X-MCP-Agent-ID quando não informado", () => {
      const cfg = gerarConfiguracaoCliente("cursor", parametrosSemAgente);
      const bloco = cfg.blocosCopiaveis[1].comando;
      expect(bloco).not.toContain("X-MCP-Agent-ID");
      expect(bloco).toContain('"Authorization": "Bearer ${env:CRM_API_KEY}"');
    });

    it("generico: inclui 4 blocos (initialize, initialized, tools/list, cleanup)", () => {
      const cfg = gerarConfiguracaoCliente("generico", parametrosBase);
      expect(cfg.blocosCopiaveis).toHaveLength(4);
      expect(cfg.blocosCopiaveis[0].rotulo).toBe("1. Inicializar sessão");
      expect(cfg.blocosCopiaveis[1].rotulo).toBe("2. Confirmar inicialização");
      expect(cfg.blocosCopiaveis[2].rotulo).toBe("3. Listar ações disponíveis");
      expect(cfg.blocosCopiaveis[3].rotulo).toBe("4. Encerrar sessão");
    });

    it("generico: initialize usa JSON-RPC 2.0 com protocolVersion 2025-03-26", () => {
      const cfg = gerarConfiguracaoCliente("generico", parametrosBase);
      const init = cfg.blocosCopiaveis[0].comando;
      expect(init).toContain('"jsonrpc": "2.0"');
      expect(init).toContain('"method": "initialize"');
      expect(init).toContain('"protocolVersion": "2025-03-26"');
      expect(init).toContain('Accept: application/json, text/event-stream');
      expect(init).toContain('Authorization: Bearer $CRM_API_KEY');
      expect(init).toContain(`X-MCP-Agent-ID: ${AGENTE_ID}`);
    })

    it("generico: initialized usa JSON-RPC notification sem id", () => {
      const cfg = gerarConfiguracaoCliente("generico", parametrosBase);
      const initialized = cfg.blocosCopiaveis[1].comando;
      expect(initialized).toContain('"jsonrpc": "2.0"');
      expect(initialized).toContain('"method": "notifications/initialized"');
      expect(initialized).not.toContain('"id"');
      expect(initialized).toContain("Mcp-Session-Id: $MCP_SESSION_ID");
    });

    it("generico: tools/list usa JSON-RPC com id=2", () => {
      const cfg = gerarConfiguracaoCliente("generico", parametrosBase);
      const tools = cfg.blocosCopiaveis[2].comando;
      expect(tools).toContain('"jsonrpc": "2.0"');
      expect(tools).toContain('"method": "tools/list"');
      expect(tools).toContain('"id": 2');
      expect(tools).toContain("Mcp-Session-Id: $MCP_SESSION_ID");
    });

    it("generico: cleanup usa DELETE no mesmo endpoint", () => {
      const cfg = gerarConfiguracaoCliente("generico", parametrosBase);
      const cleanup = cfg.blocosCopiaveis[3].comando;
      expect(cleanup).toContain('curl -X DELETE');
      expect(cleanup).toContain(`"${ENDPOINT_BASE}"`);
      expect(cleanup).toContain("Mcp-Session-Id: $MCP_SESSION_ID");
    });

    it("generico: omite headers opcionais quando não informados", () => {
      const cfg = gerarConfiguracaoCliente("generico", { endpoint: ENDPOINT_BASE });
      const init = cfg.blocosCopiaveis[0].comando;
      expect(init).not.toContain("X-MCP-Agent-ID");
      expect(init).toContain('Authorization: Bearer $CRM_API_KEY');
    });
  });
});