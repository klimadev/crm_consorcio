import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import { executarMigracaoAB } from "../scripts/migracao-ab.mjs";

const executarArquivo = promisify(execFile);
const sqlite3 = "/usr/bin/sqlite3";

async function sha256(caminho) {
  return createHash("sha256").update(await readFile(caminho)).digest("hex");
}

async function fixture(t) {
  const base = await mkdtemp(path.join(tmpdir(), "crm-migracao-ab-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const snapshotPath = path.join(base, "snapshot.sqlite3");
  const stagingDir = path.join(base, "staging-b");
  const projectDir = path.join(base, "projeto-staging");
  await Promise.all([mkdir(stagingDir), mkdir(projectDir)]);
  await executarArquivo(sqlite3, [
    snapshotPath,
    "CREATE TABLE Empresa(id TEXT PRIMARY KEY); " +
      "CREATE TABLE Lead(id TEXT PRIMARY KEY); " +
      "CREATE TABLE _prisma_migrations(id TEXT PRIMARY KEY);",
  ]);
  const informacoes = await stat(snapshotPath);
  await writeFile(path.join(base, "snapshot.json"), JSON.stringify({
    snapshot: {
      path: snapshotPath,
      sha256: await sha256(snapshotPath),
      size: informacoes.size,
    },
    database: { path: path.join(base, "origem.sqlite3") },
  }));
  return { base, snapshotPath, stagingDir, projectDir };
}

function exigirStaging(t) {
  const anterior = process.env.CRM_ENV;
  process.env.CRM_ENV = "staging";
  t.after(() => {
    if (anterior === undefined) delete process.env.CRM_ENV;
    else process.env.CRM_ENV = anterior;
  });
}

test("migration double altera somente B e preserva o hash de A", async (t) => {
  exigirStaging(t);
  const { snapshotPath, stagingDir, projectDir } = await fixture(t);
  const hashOriginal = await sha256(snapshotPath);
  let migracoes = 0;

  const resultado = await executarMigracaoAB({
    snapshotPath,
    stagingDir,
    projectDir,
    runMigration: async ({ projectDir: cwd, databasePath, databaseUrl }) => {
      migracoes += 1;
      assert.equal(cwd, projectDir);
      assert.equal(databasePath, path.join(stagingDir, "restored.sqlite3"));
      assert.equal(databaseUrl, `file:${databasePath}`);
      await executarArquivo(sqlite3, [
        databasePath,
        "CREATE TABLE MigrationDouble(id INTEGER PRIMARY KEY); " +
          "CREATE TABLE Agente(id TEXT PRIMARY KEY, autonomia TEXT NOT NULL DEFAULT 'APROVAR'); " +
          "CREATE TABLE AuditoriaMcp(id TEXT PRIMARY KEY, dry_run BOOLEAN NOT NULL DEFAULT 0);",
      ]);
    },
  });

  assert.equal(migracoes, 1);
  assert.equal(resultado.unchanged, true);
  assert.equal(resultado.sha256_before, hashOriginal);
  assert.equal(resultado.sha256_after, hashOriginal);
  assert.equal(await sha256(snapshotPath), hashOriginal);
  const { stdout } = await executarArquivo(sqlite3, [
    path.join(stagingDir, "restored.sqlite3"),
    "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = 'MigrationDouble';",
  ]);
  assert.equal(stdout.trim(), "1");
});

test("ensaio rejeita schema MCP divergente e preserva A", async (t) => {
  exigirStaging(t);
  const { snapshotPath, stagingDir, projectDir } = await fixture(t);
  const hashOriginal = await sha256(snapshotPath);

  await assert.rejects(
    executarMigracaoAB({
      snapshotPath,
      stagingDir,
      projectDir,
      runMigration: async ({ databasePath }) => {
        await executarArquivo(sqlite3, [
          databasePath,
          "CREATE TABLE Agente(id TEXT PRIMARY KEY, autonomia TEXT CHECK (autonomia IN ('AUTONOMA', 'APROVAR'))); " +
            "CREATE TABLE AuditoriaMcp(id TEXT PRIMARY KEY);",
        ]);
      },
    }),
    /dry_run ausente/,
  );
  assert.equal(await sha256(snapshotPath), hashOriginal);
});

test("guard de produção falha antes do restore e nunca executa migration", async (t) => {
  exigirStaging(t);
  const { snapshotPath, stagingDir } = await fixture(t);
  let migracoes = 0;

  await assert.rejects(
    executarMigracaoAB({
      snapshotPath,
      stagingDir,
      projectDir: "/var/www/crmconsorcio",
      runMigration: async () => {
        migracoes += 1;
      },
    }),
    /não pode ser o projeto de produção/,
  );

  assert.equal(migracoes, 0);
  await assert.rejects(stat(path.join(stagingDir, "restored.sqlite3")), { code: "ENOENT" });
});

test("fora de staging falha antes de restaurar ou migrar", async (t) => {
  exigirStaging(t);
  process.env.CRM_ENV = "production";
  const { snapshotPath, stagingDir, projectDir } = await fixture(t);
  let migracoes = 0;

  await assert.rejects(
    executarMigracaoAB({
      snapshotPath,
      stagingDir,
      projectDir,
      runMigration: async () => {
        migracoes += 1;
      },
    }),
    /CRM_ENV deve ser exatamente "staging"/,
  );

  assert.equal(migracoes, 0);
  await assert.rejects(stat(path.join(stagingDir, "restored.sqlite3")), { code: "ENOENT" });
});
