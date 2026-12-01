import { mkdtemp, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoOperacao } from "@/lib/dominio";
import { executarExportacaoBackup } from "./exportar-backup";

const contexto: ContextoOperacao = {
  id_usuario: "empresa-1",
  id_titular: "empresa-1",
  tipo_titular: "CONTA_EMPRESA",
  id_empresa: "empresa-1",
  perfil: "EMPRESA",
  id_pdv: null,
  id_chave_api: "chave-1",
  id_agente: "agente-1",
  origem: "MCP",
  correlation_id: "correlation-1",
  permitir_outbound_whatsapp: false,
};

let diretorio: string;

beforeEach(async () => {
  diretorio = await mkdtemp(path.join(tmpdir(), "crm-backup-operation-"));
});

afterEach(async () => {
  await rm(diretorio, { recursive: true, force: true });
});

describe("exportação de backup", () => {
  it("é exclusiva de EMPRESA e não gera arquivo para outros perfis", async () => {
    const gerarArquivo = vi.fn<any>();
    const resultado = await executarExportacaoBackup(
      { ...contexto, perfil: "GERENTE", tipo_titular: "FUNCIONARIO" },
      {},
      { gerarArquivo },
    );

    expect(resultado).toMatchObject({ ok: false, codigo: "SEM_PERMISSAO" });
    expect(gerarArquivo).not.toHaveBeenCalled();
  });

  it("recusa dry-run sem gerar exportação ou arquivo temporário", async () => {
    const gerarArquivo = vi.fn<any>();

    const resultado = await executarExportacaoBackup(
      { ...contexto, dry_run: true },
      {},
      { gerarArquivo },
    );

    expect(resultado).toMatchObject({ ok: false, codigo: "CONFLITO" });
    expect(gerarArquivo).not.toHaveBeenCalled();
  });

  it("remove e rejeita snapshot maior que 100 MB", async () => {
    const caminho = path.join(diretorio, "grande.sqlite");
    await writeFile(caminho, "SQLite format 3\0");
    await truncate(caminho, 100 * 1024 * 1024 + 1);

    const resultado = await executarExportacaoBackup(contexto, {}, {
      gerarArquivo: vi.fn<any>().mockResolvedValue(caminho),
    });

    expect(resultado).toMatchObject({ ok: false, codigo: "CONFLITO" });
    await expect(truncate(caminho, 0)).rejects.toMatchObject({ code: "ENOENT" });
  });
});
