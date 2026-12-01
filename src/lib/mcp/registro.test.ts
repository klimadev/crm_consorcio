import { describe, expect, it, vi } from "vitest";
import * as z from "zod/v4";
import { CATALOGO_MCP } from "@/lib/mcp/catalogo";
import {
  comporRegistroMcp,
  executarToolMcp,
} from "@/lib/mcp/registro";
import { contextoMcp } from "@/lib/contexto-operacao";

const contexto = contextoMcp({
  sessao: {
    id_usuario: "empresa-1",
    id_empresa: "empresa-1",
    perfil: "EMPRESA",
    id_pdv: null,
  },
  titular: { id: "empresa-1", tipo: "CONTA_EMPRESA" },
  idChaveApi: "chave-1",
});

describe("registry MCP", () => {
  it("valida argumentos antes de executar o domínio", async () => {
    expect.hasAssertions();
    const executar = vi.fn<(...args: never[]) => unknown>();
    const registro = comporRegistroMcp([{
      schemas: {
        crm_leads_list: z.object({ limit: z.number().int().positive() }),
      },
      handlers: { crm_leads_list: executar },
    }]);

    const resultado = await executarToolMcp({
      registro,
      nome: "crm_leads_list",
      contexto,
      args: { limit: -1 },
    });

    expect(resultado).toMatchObject({ ok: false, codigo: "VALIDACAO" });
    expect(executar).not.toHaveBeenCalled();
  });

  it("executa handler tipado com argumentos validados", async () => {
    expect.hasAssertions();
    const executar = vi.fn<(...args: never[]) => unknown>()
      .mockResolvedValue({ ok: true, dados: { leads: [] } });
    const registro = comporRegistroMcp([{
      schemas: {
        crm_leads_list: z.object({ limit: z.number().int().positive() }),
      },
      handlers: { crm_leads_list: executar },
    }]);

    const resultado = await executarToolMcp({
      registro,
      nome: "crm_leads_list",
      contexto,
      args: { limit: 10 },
    });

    expect(resultado).toStrictEqual({ ok: true, dados: { leads: [] } });
    expect(executar).toHaveBeenCalledWith(contexto, { limit: 10 });
  });

  it("rejeita duplicatas e divergência entre schema e handler", () => {
    expect.hasAssertions();
    const schema = z.object({});
    const handler = vi.fn<(...args: never[]) => unknown>();

    expect(() => comporRegistroMcp([
      { schemas: { crm_leads_list: schema }, handlers: { crm_leads_list: handler } },
      { schemas: { crm_leads_list: schema }, handlers: { crm_leads_list: handler } },
    ])).toThrow("duplicada");
    expect(() => comporRegistroMcp([{
      schemas: { crm_leads_list: schema },
      handlers: {},
    }])).toThrow("Handler ausente");
  });

  it("pode exigir cobertura integral das 54 tools", () => {
    expect.hasAssertions();

    expect(() => comporRegistroMcp([], true)).toThrow(
      `Catálogo MCP incompleto: ${CATALOGO_MCP.length}`,
    );
  });
});
