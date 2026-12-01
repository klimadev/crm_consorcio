import { rm } from "node:fs/promises";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import { registrarRecursoTemporarioMcp } from "@/lib/mcp/recursos-temporarios";
import type { RecursoTemporarioMcp } from "@/lib/mcp/recursos-temporarios";
import { esquemaExportacaoBackup } from "@/modules/backup/server/esquemas";
import { executarExportacaoBackup } from "@/modules/backup/server/exportar-backup";

type HandlerBackup = (
  contexto: ContextoOperacao,
  args: unknown,
) => Promise<ResultadoOperacao<unknown>>;

export const schemasBackup = {
  crm_backup_export: esquemaExportacaoBackup,
} as const;

export const handlersBackup = {
  crm_backup_export: async (
    contexto: ContextoOperacao,
    args: unknown,
  ): Promise<ResultadoOperacao<RecursoTemporarioMcp>> => {
    const resultado = await executarExportacaoBackup(contexto, args);
    if (!resultado.ok) return resultado;

    try {
      const recurso = await registrarRecursoTemporarioMcp(contexto, resultado.dados.caminho);
      return { ok: true, dados: recurso };
    } catch {
      await rm(resultado.dados.caminho, { force: true }).catch(() => undefined);
      return {
        ok: false,
        codigo: "ERRO_INTERNO",
        erro: "Não foi possível publicar o backup temporário.",
      };
    }
  },
} satisfies Record<keyof typeof schemasBackup, HandlerBackup>;
