#!/usr/bin/env node

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const PRODUCAO = "/var/www/crmconsorcio";
const SQLITE3 = "/usr/bin/sqlite3";
const SCRIPT = fileURLToPath(import.meta.url);
const RESTORE_DRILL = path.join(path.dirname(SCRIPT), "restore-drill-sqlite.mjs");
const executarArquivo = promisify(execFile);

function mensagemErro(erro) {
  return erro instanceof Error ? erro.message : String(erro);
}

function caminhoAbsoluto(valor, nome) {
  if (!valor || !path.isAbsolute(valor)) throw new Error(`${nome} deve ser um caminho absoluto.`);
  return path.resolve(valor);
}

async function executar(comando, argumentos, opcoes = {}) {
  try {
    return await executarArquivo(comando, argumentos, {
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
      ...opcoes,
    });
  } catch (erro) {
    erro.message = `${erro.message}\nstdout: ${erro.stdout ?? ""}\nstderr: ${erro.stderr ?? ""}`;
    throw erro;
  }
}

async function sha256(caminho) {
  const hash = createHash("sha256");
  for await (const parte of createReadStream(caminho)) hash.update(parte);
  return hash.digest("hex");
}

async function consolidarBanco(caminho) {
  await executar(SQLITE3, [caminho, "VACUUM;"]);
}

async function validarBanco(caminho) {
  const uri = pathToFileURL(caminho);
  uri.searchParams.set("mode", "ro");
  const { stdout } = await executar(SQLITE3, [
    "-batch",
    "-noheader",
    uri.href,
    "PRAGMA integrity_check; " +
      "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name IN ('Empresa', 'Lead', '_prisma_migrations'); " +
      "SELECT count(*) FROM pragma_table_info('AuditoriaMcp') WHERE name = 'dry_run'; " +
      "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = 'Agente' AND sql LIKE '%CHECK (\"autonomia\"%';",
  ]);
  const linhas = stdout.trim().split("\n");
  if (linhas[0] !== "ok") throw new Error(`Integrity check de B falhou: ${linhas[0] || "sem resposta"}`);
  if (linhas[1] !== "3") throw new Error("Schema CRM obrigatório ausente em B após a migração.");
  if (linhas[2] !== "1") throw new Error("AuditoriaMcp.dry_run ausente após a migração.");
  if (linhas[3] !== "0") throw new Error("Constraint obsoleta em Agente.autonomia após a migração.");
}

async function migrarPrisma({ projectDir, databaseUrl }) {
  await executar("corepack", ["pnpm", "exec", "prisma", "migrate", "deploy"], {
    cwd: projectDir,
    env: { ...process.env, CRM_ENV: "staging", DATABASE_URL: databaseUrl },
  });
}

export async function executarMigracaoAB({
  snapshotPath,
  stagingDir,
  projectDir,
  runMigration = migrarPrisma,
}) {
  if (process.env.CRM_ENV !== "staging") throw new Error('CRM_ENV deve ser exatamente "staging".');
  const snapshotInformado = caminhoAbsoluto(snapshotPath, "Snapshot A");
  const staging = caminhoAbsoluto(stagingDir, "Diretório staging B");
  const projetoInformado = caminhoAbsoluto(projectDir, "Projeto staging");
  const producaoReal = await realpath(PRODUCAO).catch(() => path.resolve(PRODUCAO));
  const projeto = await realpath(projetoInformado);
  if (projetoInformado === path.resolve(PRODUCAO) || projeto === producaoReal) {
    throw new Error("O projeto de migração não pode ser o projeto de produção.");
  }
  if (!(await stat(projeto)).isDirectory()) throw new Error("Projeto staging não é um diretório.");

  const snapshot = await realpath(snapshotInformado);
  const restaurado = path.join(staging, "restored.sqlite3");
  const sha256Antes = await sha256(snapshot);
  let sha256Depois;
  let falha;
  try {
    await executar(process.execPath, [RESTORE_DRILL, snapshot, staging], { cwd: projeto });
    await runMigration({
      projectDir: projeto,
      databasePath: restaurado,
      databaseUrl: `file:${restaurado}`,
    });
    await consolidarBanco(restaurado);
    await validarBanco(restaurado);
  } catch (erro) {
    falha = { erro };
  } finally {
    sha256Depois = await sha256(snapshot);
  }
  if (sha256Depois !== sha256Antes) {
    throw new Error("Falha fechada: o SHA-256 do snapshot A mudou durante a migração.");
  }
  if (falha) throw falha.erro;

  return {
    snapshot_path: snapshot,
    staging_path: staging,
    restored_path: restaurado,
    project_path: projeto,
    sha256_before: sha256Antes,
    sha256_after: sha256Depois,
    unchanged: true,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT) {
  const [snapshotPath, stagingDir, projectDir, ...extras] = process.argv.slice(2);
  if (!snapshotPath || !stagingDir || !projectDir || extras.length > 0) {
    console.error("Uso: CRM_ENV=staging node scripts/migracao-ab.mjs /abs/A.sqlite3 /abs/B-vazio /abs/projeto-staging");
    process.exitCode = 1;
  } else {
    try {
      const resultado = await executarMigracaoAB({ snapshotPath, stagingDir, projectDir });
      console.log(JSON.stringify(resultado));
    } catch (erro) {
      console.error(`Migração A/B falhou: ${mensagemErro(erro)}`);
      process.exitCode = 1;
    }
  }
}
