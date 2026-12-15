import { z } from "zod/v4";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import { listarHistoricoMcp } from "@/lib/mcp/historico";
import { esquemaPaginacaoMcp } from "@/lib/mcp/paginacao";
import { campoPeriodoHumanizado, resolverFaixaPeriodo } from "@/lib/mcp/periodo";

const schemaAuditoria = z
  .object({
    tool: z.string().trim().min(1).max(120).optional().describe("Filtra por nome da tool MCP."),
    resultado: z.string().trim().min(1).max(40).optional().describe("Filtra por resultado (ex.: SUCESSO, ERRO)."),
    periodo: campoPeriodoHumanizado.optional(),
    data_inicial: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}/).optional().describe("Data inicial ISO."),
    data_final: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}/).optional().describe("Data final ISO."),
    pagina: esquemaPaginacaoMcp.shape.pagina.optional(),
    limite: esquemaPaginacaoMcp.shape.limite.optional(),
  })
  .strict()
  .describe("Histórico de auditoria das operações MCP.");

export const schemasAuditoria = { crm_audit_history_list: schemaAuditoria };

export const handlersAuditoria = {
  crm_audit_history_list: async (
    contexto: ContextoOperacao,
    args: unknown,
  ): Promise<ResultadoOperacao<unknown>> => {
    const parsed = schemaAuditoria.safeParse(args ?? {});
    if (!parsed.success) {
      return { ok: false, codigo: "VALIDACAO", erro: "Parâmetros de auditoria inválidos." };
    }
    const faixa = resolverFaixaPeriodo({
      periodo: parsed.data.periodo,
      data_inicial: parsed.data.data_inicial,
      data_final: parsed.data.data_final,
    });
    if (faixa.erro) return { ok: false, codigo: "VALIDACAO", erro: faixa.erro };
    try {
      const resultado = await listarHistoricoMcp(contexto, {
        tool: parsed.data.tool,
        resultado: parsed.data.resultado,
        de: faixa.faixa && (parsed.data.periodo || parsed.data.data_inicial) ? faixa.faixa.inicio : undefined,
        ate: faixa.faixa && (parsed.data.periodo || parsed.data.data_final) ? faixa.faixa.fim : undefined,
        pagina: parsed.data.pagina ?? 1,
        porPagina: parsed.data.limite ?? 20,
        // Escopo de empresa só para EMPRESA; demais veem o próprio titular.
        escopo: contexto.perfil === "EMPRESA" ? "empresa" : undefined,
      });
      return { ok: true, dados: resultado };
    } catch {
      return { ok: false, codigo: "ERRO_INTERNO", erro: "Erro ao consultar auditoria." };
    }
  },
};
