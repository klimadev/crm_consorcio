import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoOperacao } from "@/lib/dominio";

vi.mock("@/lib/permissoes", () => ({ exigirSessao: vi.fn<any>() }));
vi.mock("@/modules/leads/server/operacoes", () => ({
  leadsOperacoes: {
    listar: { executar: vi.fn<any>() }, obter: { executar: vi.fn<any>() }, sincronizar: { executar: vi.fn<any>() },
    listarEstagios: { executar: vi.fn<any>() }, criar: { executar: vi.fn<any>() }, atualizar: { executar: vi.fn<any>() },
    mover: { executar: vi.fn<any>() }, aprovar: { executar: vi.fn<any>() }, excluir: { executar: vi.fn<any>() },
    criarTransferencia: { executar: vi.fn<any>() }, responderTransferencia: { executar: vi.fn<any>() },
    cancelarTransferencia: { executar: vi.fn<any>() }, redistribuir: { executar: vi.fn<any>() },
    listarProdutos: { executar: vi.fn<any>() }, anexarProduto: { executar: vi.fn<any>() },
    atualizarProduto: { executar: vi.fn<any>() }, removerProduto: { executar: vi.fn<any>() },
  },
}));

import { exigirSessao } from "@/lib/permissoes";
import { leadsOperacoes } from "@/modules/leads/server/operacoes";
import { handlersLeads } from "@/lib/mcp/tools/leads";
import { GET as listarHttp, POST as criarHttp } from "./route";
import { GET as obterHttp, PATCH as atualizarHttp, DELETE as excluirHttp } from "./[id]/route";
import { GET as syncHttp } from "./sync/route";
import { GET as estagiosHttp } from "@/app/api/estagios/route";
import { PATCH as moverHttp } from "./[id]/mover/route";
import { POST as aprovarHttp } from "./[id]/aprovar/route";
import { POST as transferirHttp, PATCH as responderHttp, DELETE as cancelarHttp } from "./[id]/transferencia/route";
import { POST as redistribuirHttp } from "./redistribuir-em-atendimento/route";
import { GET as produtosHttp, POST as anexarHttp } from "./[id]/produtos/route";
import { PATCH as atualizarProdutoHttp, DELETE as removerProdutoHttp } from "./[id]/produtos/[leadProdutoId]/route";

const contextoMcp: ContextoOperacao = {
  id_usuario: "func-1", id_titular: "func-1", tipo_titular: "FUNCIONARIO",
  id_empresa: "emp-1", perfil: "EMPRESA", id_pdv: null,
  id_chave_api: "key-1", id_agente: null, origem: "MCP", correlation_id: "corr-1",
  permitir_outbound_whatsapp: false,
};

type CasoParidade = {
  tool: keyof typeof handlersLeads;
  operacao: keyof typeof leadsOperacoes;
  http: (request: never, params: never) => Promise<Response>;
  url: string;
  metodo: "GET" | "POST" | "PATCH" | "DELETE";
  entrada: Record<string, unknown>;
  params?: Record<string, string>;
  status?: number;
};

const casos: CasoParidade[] = [
  { tool: "crm_leads_list", operacao: "listar", http: listarHttp, url: "/api/leads", metodo: "GET", entrada: {} },
  { tool: "crm_lead_get", operacao: "obter", http: obterHttp, url: "/api/leads/lead-1", metodo: "GET", entrada: { id: "lead-1" }, params: { id: "lead-1" } },
  { tool: "crm_leads_sync", operacao: "sincronizar", http: syncHttp, url: "/api/leads/sync", metodo: "GET", entrada: {} },
  { tool: "crm_stages_list", operacao: "listarEstagios", http: estagiosHttp, url: "/api/estagios", metodo: "GET", entrada: {} },
  { tool: "crm_lead_create", operacao: "criar", http: criarHttp, url: "/api/leads", metodo: "POST", entrada: { nome: "Lead", telefone: "11999999999", valor_consorcio: 1000, id_estagio: "est-1", id_funcionario: "func-1" } },
  { tool: "crm_lead_update", operacao: "atualizar", http: atualizarHttp, url: "/api/leads/lead-1", metodo: "PATCH", entrada: { id: "lead-1", observacoes: "nota" }, params: { id: "lead-1" } },
  { tool: "crm_lead_move", operacao: "mover", http: moverHttp, url: "/api/leads/lead-1/mover", metodo: "PATCH", entrada: { id: "lead-1", id_estagio: "est-2" }, params: { id: "lead-1" } },
  { tool: "crm_lead_approve", operacao: "aprovar", http: aprovarHttp, url: "/api/leads/lead-1/aprovar", metodo: "POST", entrada: { id: "lead-1" }, params: { id: "lead-1" } },
  { tool: "crm_lead_delete", operacao: "excluir", http: excluirHttp, url: "/api/leads/lead-1", metodo: "DELETE", entrada: { id: "lead-1" }, params: { id: "lead-1" } },
  { tool: "crm_lead_transfer_create", operacao: "criarTransferencia", http: transferirHttp, url: "/api/leads/lead-1/transferencia", metodo: "POST", entrada: { id: "lead-1", id_funcionario_destino: "func-2" }, params: { id: "lead-1" }, status: 201 },
  { tool: "crm_lead_transfer_respond", operacao: "responderTransferencia", http: responderHttp, url: "/api/leads/lead-1/transferencia", metodo: "PATCH", entrada: { id: "lead-1", acao: "ACEITAR" }, params: { id: "lead-1" } },
  { tool: "crm_lead_transfer_cancel", operacao: "cancelarTransferencia", http: cancelarHttp, url: "/api/leads/lead-1/transferencia", metodo: "DELETE", entrada: { id: "lead-1" }, params: { id: "lead-1" } },
  { tool: "crm_leads_redistribute", operacao: "redistribuir", http: redistribuirHttp, url: "/api/leads/redistribuir-em-atendimento", metodo: "POST", entrada: { modo: "indefinidos" } },
  { tool: "crm_lead_products_list", operacao: "listarProdutos", http: produtosHttp, url: "/api/leads/lead-1/produtos", metodo: "GET", entrada: { id: "lead-1" }, params: { id: "lead-1" } },
  { tool: "crm_lead_product_attach", operacao: "anexarProduto", http: anexarHttp, url: "/api/leads/lead-1/produtos", metodo: "POST", entrada: { id: "lead-1", id_produto: "prod-1", valores_layout: {} }, params: { id: "lead-1" }, status: 201 },
  { tool: "crm_lead_product_update", operacao: "atualizarProduto", http: atualizarProdutoHttp, url: "/api/leads/lead-1/produtos/lp-1", metodo: "PATCH", entrada: { id: "lead-1", leadProdutoId: "lp-1", observacoes: "nota" }, params: { id: "lead-1", leadProdutoId: "lp-1" } },
  { tool: "crm_lead_product_remove", operacao: "removerProduto", http: removerProdutoHttp, url: "/api/leads/lead-1/produtos/lp-1", metodo: "DELETE", entrada: { id: "lead-1", leadProdutoId: "lp-1" }, params: { id: "lead-1", leadProdutoId: "lp-1" } },
];

describe("paridade HTTP/MCP das 17 capabilities de leads", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(exigirSessao).mockResolvedValue({
      erro: null,
      sessao: { id_usuario: "func-1", id_empresa: "emp-1", perfil: "EMPRESA", id_pdv: null },
    });
  });

  it.each(casos)("$tool usa o mesmo núcleo e contrato de dados", async (caso) => {
    const dados = { execucao: caso.tool };
    vi.mocked(leadsOperacoes[caso.operacao].executar).mockResolvedValue({ ok: true, dados });
    const resultadoMcp = await handlersLeads[caso.tool](contextoMcp, caso.entrada);
    const { id: _id, leadProdutoId: _leadProdutoId, ...body } = caso.entrada;
    const request = new Request(`http://localhost${caso.url}`, {
      method: caso.metodo,
      ...(["POST", "PATCH"].includes(caso.metodo) ? { body: JSON.stringify(body) } : {}),
    });
    const response = await caso.http(request as never, { params: Promise.resolve(caso.params ?? {}) } as never);

    expect(response.status).toBe(caso.status ?? 200);
    expect(await response.json()).toEqual(dados);
    expect(resultadoMcp).toEqual({ ok: true, dados });
    expect(leadsOperacoes[caso.operacao].executar).toHaveBeenCalledTimes(2);
    expect(vi.mocked(leadsOperacoes[caso.operacao].executar).mock.calls[0][0].origem).toBe("MCP");
    expect(vi.mocked(leadsOperacoes[caso.operacao].executar).mock.calls[1][0].origem).toBe("WEB");
    expect(vi.mocked(leadsOperacoes[caso.operacao].executar).mock.calls[1][1]).toEqual(caso.entrada);
  });
});
