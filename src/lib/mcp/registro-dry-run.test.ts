import { describe, expect, it, vi } from "vitest";
import * as z from "zod/v4";
import { contextoMcp } from "@/lib/contexto-operacao";
import { comporRegistroMcp, executarToolMcp } from "@/lib/mcp/registro";
import { executarEmDryRunPrisma } from "@/lib/prisma";

vi.mock("@/lib/prisma", () => ({
  executarEmDryRunPrisma: vi.fn<any>(async (operacao: () => Promise<unknown>) => operacao()),
}));

const contexto = {
  ...contextoMcp({
    sessao: {
      id_usuario: "empresa-1",
      id_empresa: "empresa-1",
      perfil: "EMPRESA",
      id_pdv: null,
    },
    titular: { id: "empresa-1", tipo: "CONTA_EMPRESA" },
    idChaveApi: "chave-1",
  }),
  permitir_outbound_whatsapp: true,
};

describe("dry-run no registry MCP", () => {
  it("executa o domínio real com contexto protegido e preserva o resultado", async () => {
    const executar = vi.fn<any>().mockResolvedValue({ ok: true, dados: { lead: { id: "lead-real" } } });
    const registro = comporRegistroMcp([{
      schemas: { crm_lead_create: z.object({ nome: z.string() }) },
      handlers: { crm_lead_create: executar },
      dryRun: ["crm_lead_create"],
    }]);

    const resultado = await executarToolMcp({
      registro,
      nome: "crm_lead_create",
      contexto,
      args: { nome: "Lead" },
      dryRun: true,
    });

    expect(resultado).toEqual({ ok: true, dados: { lead: { id: "lead-real" } } });
    expect(executarEmDryRunPrisma).toHaveBeenCalledOnce();
    expect(executar).toHaveBeenCalledWith({
      ...contexto,
      dry_run: true,
      permitir_outbound_whatsapp: false,
    }, { nome: "Lead" });
  });

  it("recusa sem efeitos uma tool cuja segurança não foi declarada", async () => {
    const executar = vi.fn<any>();
    const registro = comporRegistroMcp([{
      schemas: { crm_backup_export: z.object({}).strict() },
      handlers: { crm_backup_export: executar },
    }]);

    const resultado = await executarToolMcp({
      registro,
      nome: "crm_backup_export",
      contexto,
      args: {},
      dryRun: true,
    });

    expect(resultado).toMatchObject({ ok: false, codigo: "CONFLITO" });
    expect(executar).not.toHaveBeenCalled();
    expect(executarEmDryRunPrisma).not.toHaveBeenCalled();
  });
});
