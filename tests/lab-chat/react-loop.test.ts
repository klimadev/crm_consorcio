import { describe, expect, it, vi } from "vitest";
import { z } from "zod/v4";
import {
  converterToolsOpenAi,
  criarExecutorMcpLab,
  executarLoopReact,
  toolsPermitidasLab,
  truncarResultadoTool,
  type EventoReact,
  type ProviderChat,
} from "@/modules/laboratorio/lab-chat/lib/react-loop";
import type { RegistroMcp } from "@/lib/mcp/registro";
import type { ContextoOperacao } from "@/lib/dominio";

const contextoBase: ContextoOperacao = {
  id_usuario: "u1",
  id_titular: "e1",
  tipo_titular: "CONTA_EMPRESA",
  id_empresa: "e1",
  perfil: "EMPRESA",
  id_pdv: null,
  id_chave_api: null,
  id_agente: null,
  origem: "MCP",
  correlation_id: "c1",
  permitir_outbound_whatsapp: false,
};

function registroFake(): RegistroMcp {
  const schema = z.object({ termo: z.string().optional() });
  const executar = vi.fn<() => Promise<{ dados: { id: string }[]; ok: true }>>(async () => ({ dados: [{ id: "l1" }], ok: true as const }));
  return {
    crm_leads_list: { schema, executar },
    crm_lead_create: { schema, executar },
  } as unknown as RegistroMcp;
}

describe("toolsPermitidasLab (F1 read-only)", () => {
  it("expõe só categoria read e respeita perfil", () => {
    const paraEmpresa = toolsPermitidasLab("EMPRESA");
    expect(paraEmpresa.length).toBeGreaterThan(0);
    expect(paraEmpresa.every((t) => t.categoria === "read")).toBe(true);
    expect(paraEmpresa.some((t) => t.nome === "crm_backup_export")).toBe(false);

    const paraColaborador = toolsPermitidasLab("COLABORADOR").map((t) => t.nome);
    expect(paraColaborador).toContain("crm_leads_list");
    expect(paraColaborador).not.toContain("crm_receipts_summary");
  });

  it("converte schemas Zod para OpenAI tools sem $schema", () => {
    const tools = converterToolsOpenAi(registroFake(), "EMPRESA");
    expect(tools.map((t) => t.function.name)).toEqual(["crm_leads_list"]);
    expect(tools[0].function.parameters).not.toHaveProperty("$schema");
    expect(tools[0].function.parameters.type).toBe("object");
  });
});

describe("executarLoopReact", () => {
  it("faz tool call, injeta resultado e streama a resposta final", async () => {
    const eventos: EventoReact[] = [];
    let chamada = 0;
    const provider: ProviderChat = async ({ onDeltaTexto }) => {
      chamada++;
      if (chamada === 1) {
        return {
          content: "",
          finishReason: "tool_calls",
          toolCalls: [
            {
              id: "call_1",
              type: "function",
              function: { name: "crm_leads_list", arguments: JSON.stringify({ termo: "ana" }) },
            },
          ],
        };
      }
      onDeltaTexto("Encontrei ");
      onDeltaTexto("1 lead.");
      return { content: "Encontrei 1 lead.", finishReason: "stop", toolCalls: [] };
    };
    const executarTool = vi.fn<() => Promise<{ dados: { id: string }[]; ok: true }>>(async () => ({ dados: [{ id: "l1" }], ok: true as const }));

    const { textoFinal } = await executarLoopReact({
      provider,
      model: "fake",
      mensagens: [{ role: "user", content: "quantos leads da Ana?" }],
      tools: [],
      executarTool,
      onEvento: (e) => eventos.push(e),
    });

    expect(executarTool).toHaveBeenCalledWith("crm_leads_list", { termo: "ana" });
    expect(textoFinal).toBe("Encontrei 1 lead.");
    expect(eventos.map((e) => e.tipo)).toEqual(["tool_call", "tool_result", "delta", "delta", "fim"]);
  });

  it("respeita max_steps quando o provider insiste em tool calls", async () => {
    const provider: ProviderChat = async () => ({
      content: "",
      finishReason: "tool_calls",
      toolCalls: [
        { id: "c", type: "function", function: { name: "crm_leads_list", arguments: "{}" } },
      ],
    });
    const eventos: EventoReact[] = [];
    await executarLoopReact({
      provider,
      model: "fake",
      mensagens: [{ role: "user", content: "loop" }],
      tools: [],
      executarTool: async () => ({ ok: true, dados: [] }),
      maxSteps: 2,
      onEvento: (e) => eventos.push(e),
    });
    expect(eventos.at(-1)).toEqual({ tipo: "fim", motivo: "max_steps" });
  });

  it("truncamento preserva total estruturado e resume só a lista", () => {
    const muitos = Array.from({ length: 60 }, (_, i) => ({ id: `${i}`, nome: "x".repeat(200) }));
    const saida = JSON.parse(
      truncarResultadoTool({ ok: true, dados: { leads: muitos, total: 949, pagina: 1, limite: 50, tem_mais: true } }),
    ) as { dados: { leads: unknown[]; total: number; aviso_truncamento?: string } };
    expect(saida.dados.total).toBe(949);
    expect(saida.dados.leads.length).toBeLessThanOrEqual(20);
    expect(saida.dados.aviso_truncamento).toContain("total");
  });

  it("forma real do leads_list: total sobrevive com estagios/funcionarios grandes", () => {
    const leadPesado = (i: number) => ({
      id: `lead-${i}`,
      nome: `Lead ${i}`,
      atualizado_em: "2026-12-01T00:00:00.000Z",
      dias_parado: 11,
      observacoes: "x".repeat(300),
      funcionario: { id_pdv: "pdv-1", pdv: { id: "pdv-1", nome: "TERESINA - PI" } },
      gestores: [{ nome: "Gerente Um" }, { nome: "Gerente Dois" }],
    });
    const bruto = JSON.stringify({
      ok: true,
      dados: {
        estagios: Array.from({ length: 12 }, (_, i) => ({ id: `est-${i}`, nome: `Estágio ${i}`.repeat(10) })),
        leads: Array.from({ length: 50 }, (_, i) => leadPesado(i)),
        total: 554,
        pagina: 1,
        limite: 50,
        tem_mais: true,
        funcionarios: Array.from({ length: 40 }, (_, i) => ({ id: `f-${i}`, nome: `Funcionário ${i}`.repeat(8) })),
        pdvs: Array.from({ length: 6 }, (_, i) => ({ id: `pdv-${i}`, nome: `PDV ${i}`.repeat(8) })),
      },
    });
    expect(bruto.length).toBeGreaterThan(12000);
    const saida = truncarResultadoTool(JSON.parse(bruto));
    expect(saida.length).toBeLessThanOrEqual(12000);
    expect(() => JSON.parse(saida)).not.toThrow();
    const dados = JSON.parse(saida).dados as {
      total: number; pagina: number; limite: number; tem_mais: boolean;
      leads: unknown[]; itens_pagina: number; mostrando: number;
      aviso_truncamento: string;
    };
    expect(dados.total).toBe(554);
    expect(dados.pagina).toBe(1);
    expect(dados.tem_mais).toBe(true);
    expect(dados.itens_pagina).toBe(50);
    expect(dados.mostrando).toBe(dados.leads.length);
    expect(dados.aviso_truncamento).toContain("total");
    // total vem ANTES da lista no JSON: mesmo se algo cortar depois, a contagem já foi lida.
    expect(saida.indexOf('"total"')).toBeLessThan(saida.indexOf('"leads"'));
  });

  it("item gigante individual: amostra encolhe até caber, JSON sempre íntegro", () => {
    const gigante = { id: "lead-1", observacoes: "y".repeat(9000) };
    const muitos = [gigante, { id: "lead-2", observacoes: "z".repeat(9000) }];
    const saida = truncarResultadoTool({ ok: true, dados: { leads: muitos, total: 2, tem_mais: false } });
    expect(saida.length).toBeLessThanOrEqual(12000);
    const dados = JSON.parse(saida).dados as { total: number; leads: unknown[]; mostrando: number };
    expect(dados.total).toBe(2);
    expect(dados.mostrando).toBe(dados.leads.length);
    expect(dados.mostrando).toBeLessThanOrEqual(1);
  });

  it("truncamento preserva total_paginas e reconhece carteira/produtos como lista principal", () => {
    const muitos = Array.from({ length: 40 }, (_, i) => ({ id: `c-${i}`, nome: "y".repeat(400) }));
    const saida = truncarResultadoTool({
      ok: true,
      dados: { carteira: muitos, total: 123, pagina: 2, limite: 20, total_paginas: 7, tem_mais: true },
    });
    expect(saida.length).toBeLessThanOrEqual(12000);
    const dados = JSON.parse(saida).dados as { total: number; total_paginas: number; pagina: number; tem_mais: boolean; carteira: unknown[] };
    expect(dados.total).toBe(123);
    expect(dados.total_paginas).toBe(7);
    expect(dados.pagina).toBe(2);
    expect(dados.tem_mais).toBe(true);
    expect(dados.carteira.length).toBeLessThanOrEqual(20);
  });

  it("executor do lab bloqueia escrita mesmo se o modelo pedir", async () => {
    const executar = criarExecutorMcpLab(registroFake(), contextoBase);
    const resultado = await executar("crm_lead_create", {});
    expect(resultado).toStrictEqual({
      codigo: "SEM_PERMISSAO",
      erro: "Tool fora do escopo do laboratório: crm_lead_create",
      ok: false,
    });
  });
});

describe("resiliência adversarial (sem prompt)", () => {
  it("cobertura: vazio, erro e sem-total são marcados estruturalmente", async () => {
    const { coberturaDoResultado } = await import(
      "@/modules/laboratorio/lab-chat/lib/react-loop"
    );
    expect(
      coberturaDoResultado({ ok: true, dados: { leads: [], total: 0 } }).estado,
    ).toBe("vazio");
    expect(coberturaDoResultado({ ok: false, erro: "x" } as never).estado).toBe("parcial");
    expect(
      coberturaDoResultado({ ok: true, dados: { itens: [1, 2] } }).estado,
    ).toBe("incompleto");
    expect(
      coberturaDoResultado({ ok: true, dados: { leads: [{ id: "1" }], total: 1 } }).estado,
    ).toBe("completo");
  });

  it("JSON invalido de arguments nao executa tool e devolve erro estruturado", async () => {
    let chamada = 0;
    const provider: ProviderChat = async () => {
      chamada++;
      if (chamada === 1) {
        return {
          content: "",
          finishReason: "tool_calls",
          toolCalls: [
            { id: "c1", type: "function", function: { name: "crm_leads_list", arguments: "{quebrado" } },
          ],
        };
      }
      return { content: "nao consegui montar a busca", finishReason: "stop", toolCalls: [] };
    };
    const executarTool = vi.fn(async () => ({ ok: true as const, dados: [] }));
    const { mensagens } = await executarLoopReact({
      provider, model: "fake",
      mensagens: [{ role: "user", content: "busca" }],
      tools: [], executarTool: executarTool as never,
    });
    expect(executarTool).not.toHaveBeenCalled();
    const toolMsg = mensagens.find((m) => m.role === "tool") as { content: string };
    expect(JSON.parse(toolMsg.content).erro).toBe("VALIDACAO");
  });

  it("anti-repeticao: mesma chamada 3x e bloqueada sem executar de novo", async () => {
    let chamada = 0;
    const provider: ProviderChat = async () => {
      chamada++;
      if (chamada <= 3) {
        return {
          content: "",
          finishReason: "tool_calls",
          toolCalls: [
            { id: `c${chamada}`, type: "function", function: { name: "crm_leads_list", arguments: "{}" } },
          ],
        };
      }
      return { content: "parei de repetir", finishReason: "stop", toolCalls: [] };
    };
    const executarTool = vi.fn(async () => ({ ok: true as const, dados: { total: 0, leads: [] } }));
    const { mensagens } = await executarLoopReact({
      provider, model: "fake",
      mensagens: [{ role: "user", content: "repete" }],
      tools: [], executarTool: executarTool as never, maxSteps: 6,
    });
    expect(executarTool).toHaveBeenCalledTimes(2);
    const repetida = mensagens.filter(
      (m) => m.role === "tool" && JSON.parse((m as { content: string }).content).erro === "REPETIDA",
    );
    expect(repetida).toHaveLength(1);
  });

  it("max_steps dispara sintese final sem tools (nao devolve vazio calado)", async () => {
    let chamada = 0;
    const provider: ProviderChat = async ({ tools }) => {
      chamada++;
      if (tools.length === 0) {
        return { content: "Sintese: nao tenho dados suficientes.", finishReason: "stop", toolCalls: [] };
      }
      return {
        content: "",
        finishReason: "tool_calls",
        toolCalls: [
          { id: `c${chamada}`, type: "function", function: { name: "crm_leads_list", arguments: JSON.stringify({ pagina: chamada }) } },
        ],
      };
    };
    const { textoFinal } = await executarLoopReact({
      provider, model: "fake",
      mensagens: [{ role: "user", content: "loop" }],
      tools: [{} as never], executarTool: async () => ({ ok: true as const, dados: { total: 0, leads: [] } }),
      maxSteps: 2,
    });
    expect(textoFinal).toContain("Sintese: nao tenho dados suficientes.");
  });

  it("numerosSemEvidencia detecta numero inventado ausente das tools", async () => {
    const { numerosSemEvidencia } = await import(
      "@/modules/laboratorio/lab-chat/lib/react-loop"
    );
    const evid = [JSON.stringify({ ok: true, dados: { total: 949, leads: [] } })];
    expect(numerosSemEvidencia("Foram 949 leads e 77777 vendas", evid)).toEqual(["77777"]);
    expect(numerosSemEvidencia("Foram 949 leads", evid)).toEqual([]);
  });
});
