import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const migrationPath = resolve(
  process.cwd(),
  "prisma/migrations/20261127030000_mcp_persistencia/migration.sql",
);

describe("migração MCP aditiva", () => {
  it("cria todos os modelos sem alterar ou remover estruturas existentes", () => {
    const sql = readFileSync(migrationPath, "utf8");

    for (const tabela of [
      "ChaveApi",
      "Agente",
      "AgenteVersao",
      "AuditoriaMcp",
      "SolicitacaoAprovacao",
      "IdempotenciaMcp",
      "RateLimitMcp",
    ]) {
      expect(sql).toContain(`CREATE TABLE "${tabela}"`);
    }
    expect(sql).not.toMatch(/\b(?:DROP|ALTER|RENAME)\s+TABLE\b/i);
    expect(sql).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(sql).toContain('"preset_id" TEXT');
    expect(sql).toContain('"dry_run" BOOLEAN NOT NULL DEFAULT 0');
    expect(sql).not.toContain('"autonomia" TEXT NOT NULL DEFAULT \'APROVAR\' CHECK');
    expect(sql).toContain("AgenteVersao_snapshot_imutavel");
  });

  it("possui unicidade de segurança e índices de retenção", () => {
    const sql = readFileSync(migrationPath, "utf8");

    expect(sql).toContain('CREATE UNIQUE INDEX "ChaveApi_hash_segredo_key"');
    expect(sql).toContain('CREATE UNIQUE INDEX "ChaveApi_prefixo_key"');
    expect(sql).toContain('CREATE UNIQUE INDEX "SolicitacaoAprovacao_id_chave_api_chave_idempotencia_key"');
    expect(sql).toContain('CREATE UNIQUE INDEX "IdempotenciaMcp_id_chave_api_chave_key"');
    expect(sql).toContain('CREATE UNIQUE INDEX "RateLimitMcp_id_chave_api_classe_janela_inicio_key"');
    expect(sql).toContain('CREATE INDEX "AuditoriaMcp_criado_em_idx"');
    expect(sql).toContain('CREATE INDEX "SolicitacaoAprovacao_criado_em_idx"');
    expect(sql).toContain('CREATE INDEX "RateLimitMcp_expira_em_idx"');
    expect(sql).toContain('CREATE INDEX "Agente_preset_id_idx"');
  });
});
