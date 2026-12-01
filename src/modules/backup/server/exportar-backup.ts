import { rm, stat } from "node:fs/promises";
import { gerarArquivoBackupDoTenant } from "@/lib/backup-sqlite";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import { esquemaExportacaoBackup } from "./esquemas";

export { esquemaExportacaoBackup } from "./esquemas";
export type { EntradaExportacaoBackup } from "./esquemas";

const TAMANHO_MAXIMO_BACKUP = 100 * 1024 * 1024;
export type SaidaExportacaoBackupInterna = {
  caminho: string;
  tamanho: number;
};

type OpcoesExportacaoBackup = {
  gerarArquivo?: (idEmpresa: string) => Promise<string>;
};

export async function executarExportacaoBackup(
  contexto: ContextoOperacao,
  entrada: unknown,
  opcoes: OpcoesExportacaoBackup = {},
): Promise<ResultadoOperacao<SaidaExportacaoBackupInterna>> {
  if (contexto.perfil !== "EMPRESA") {
    return { ok: false, codigo: "SEM_PERMISSAO", erro: "Sem permissão." };
  }

  if (!esquemaExportacaoBackup.safeParse(entrada).success) {
    return { ok: false, codigo: "VALIDACAO", erro: "A exportação não aceita argumentos." };
  }
  if (contexto.dry_run) {
    return {
      ok: false,
      codigo: "CONFLITO",
      erro: "A exportação de backup não pode ser validada em dry-run sem gerar um arquivo.",
    };
  }

  const gerarArquivo = opcoes.gerarArquivo ?? gerarArquivoBackupDoTenant;
  let caminho: string | undefined;
  try {
    caminho = await gerarArquivo(contexto.id_empresa);
    const informacoes = await stat(caminho);
    if (informacoes.size > TAMANHO_MAXIMO_BACKUP) {
      await rm(caminho, { force: true });
      return {
        ok: false,
        codigo: "CONFLITO",
        erro: "O backup sanitizado excede o limite de 100 MB.",
      };
    }

    return { ok: true, dados: { caminho, tamanho: informacoes.size } };
  } catch {
    if (caminho) await rm(caminho, { force: true }).catch(() => undefined);
    return {
      ok: false,
      codigo: "ERRO_INTERNO",
      erro: "Não foi possível gerar o backup sanitizado.",
    };
  }
}
