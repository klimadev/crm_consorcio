#!/usr/bin/env node

import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { constants as constantesFs, createReadStream } from "node:fs";
import {
  chmod,
  copyFile,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const SQLITE3 = "/usr/bin/sqlite3";

function mensagemErro(erro) {
  return erro instanceof Error ? erro.message : String(erro);
}

function executarSqlite(caminho, sql) {
  const uri = pathToFileURL(caminho);
  uri.searchParams.set("mode", "ro");
  return new Promise((resolve, reject) => {
    const processo = spawn(SQLITE3, ["-batch", "-noheader", uri.href, sql], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    const saida = [];
    const erro = [];
    processo.stdout.on("data", (parte) => saida.push(parte));
    processo.stderr.on("data", (parte) => erro.push(parte));
    processo.on("error", (falha) => reject(falha));
    processo.on("close", (codigo) => {
      const stdout = Buffer.concat(saida).toString("utf8").trim();
      const stderr = Buffer.concat(erro).toString("utf8").trim();
      if (codigo !== 0) {
        reject(new Error(`sqlite3 terminou com código ${codigo}${stderr ? `: ${stderr}` : ""}`));
        return;
      }
      resolve(stdout);
    });
  });
}

async function sha256(caminho) {
  const hash = createHash("sha256");
  const fluxo = createReadStream(caminho);
  for await (const parte of fluxo) hash.update(parte);
  return hash.digest("hex");
}

async function validarSchemaCrm(caminho) {
  const resultado = await executarSqlite(
    caminho,
    "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name IN ('Empresa', 'Lead', '_prisma_migrations');",
  );
  if (resultado !== "3") {
    throw new Error("Schema CRM obrigatório ausente: Empresa, Lead e _prisma_migrations.");
  }
}

function caminhoAbsoluto(valor, nome) {
  if (!valor || !path.isAbsolute(valor)) throw new Error(`${nome} deve ser um caminho absoluto.`);
  return path.normalize(valor);
}

async function restaurar(snapshotArgumento, destinoArgumento) {
  const snapshot = await realpath(caminhoAbsoluto(snapshotArgumento, "Snapshot"));
  if (!(await stat(snapshot)).isFile()) throw new Error("Snapshot não é um arquivo.");
  const destino = caminhoAbsoluto(destinoArgumento, "Diretório de staging");
  const caminhoManifesto = snapshot.replace(/\.sqlite3$/, ".json");
  if (caminhoManifesto === snapshot) throw new Error("Snapshot deve ter extensão .sqlite3.");

  const manifesto = JSON.parse(await readFile(caminhoManifesto, "utf8"));
  if (
    !manifesto.snapshot?.sha256 ||
    !Number.isSafeInteger(manifesto.snapshot?.size) ||
    !manifesto.snapshot?.path ||
    !manifesto.database?.path
  ) {
    throw new Error("Manifesto deve conter SHA-256, tamanho, snapshot.path e banco de origem.");
  }
  const snapshotDeclarado = path.resolve(path.dirname(snapshot), manifesto.snapshot.path);
  if ((await realpath(snapshotDeclarado)) !== snapshot) {
    throw new Error("O manifesto informado pertence a outro snapshot.");
  }
  await validarSchemaCrm(snapshot);

  const bancoOriginal = path.resolve(manifesto.database.path);
  const restaurado = path.join(destino, "restored.sqlite3");
  if (
    destino === path.dirname(bancoOriginal) ||
    restaurado === bancoOriginal ||
    restaurado === snapshot
  ) {
    throw new Error("O restore drill exige destino diferente do banco de origem e do snapshot.");
  }

  const informacoes = await stat(snapshot);
  if (informacoes.size !== manifesto.snapshot.size) {
    throw new Error("Tamanho do snapshot diverge do manifesto.");
  }
  if ((await sha256(snapshot)) !== manifesto.snapshot.sha256) {
    throw new Error("SHA-256 do snapshot diverge do manifesto.");
  }

  await mkdir(destino, { recursive: true, mode: 0o700 });
  if ((await readdir(destino)).length > 0) {
    throw new Error("O diretório de staging deve estar vazio; nenhum arquivo será sobrescrito.");
  }

  const temporario = path.join(destino, `.${randomUUID()}.sqlite3.tmp`);
  let restauradoCriado = false;
  try {
    await copyFile(snapshot, temporario, constantesFs.COPYFILE_EXCL);
    await chmod(temporario, 0o600);
    if ((await sha256(temporario)) !== manifesto.snapshot.sha256) {
      throw new Error("SHA-256 divergente após copiar o snapshot para staging.");
    }
    const integridade = await executarSqlite(temporario, "PRAGMA integrity_check;");
    if (integridade !== "ok") throw new Error(`Integrity check da restauração falhou: ${integridade}`);

    await rename(temporario, restaurado);
    restauradoCriado = true;
    await chmod(restaurado, 0o600);
    const smokeSqlite = await executarSqlite(
      restaurado,
      "PRAGMA integrity_check; " +
        "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name IN ('Empresa', 'Lead', '_prisma_migrations'); " +
        "SELECT count(*) FROM sqlite_master WHERE type = 'table';",
    );
    const linhas = smokeSqlite.split("\n");
    if (linhas[0] !== "ok" || linhas[1] !== "3" || !/^\d+$/.test(linhas[2] ?? "")) {
      throw new Error(`Smoke SQLite read-only inesperado: ${smokeSqlite || "sem resposta"}`);
    }

    console.log(
      JSON.stringify({
        restored_path: restaurado,
        integrity_check: "ok",
        required_tables: Number(linhas[1]),
        tables: Number(linhas[2]),
        sqlite_read_only: "ok",
      }),
    );
  } catch (erro) {
    if (restauradoCriado) await rm(restaurado, { force: true });
    throw erro;
  } finally {
    await rm(temporario, { force: true });
  }
}

const [snapshot, destino, ...extras] = process.argv.slice(2);
if (!snapshot || !destino || extras.length > 0) {
  console.error("Uso: node scripts/restore-drill-sqlite.mjs /abs/snapshot.sqlite3 /abs/staging-vazio");
  process.exitCode = 1;
} else {
  try {
    await restaurar(snapshot, destino);
  } catch (erro) {
    console.error(`Restore drill falhou: ${mensagemErro(erro)}`);
    process.exitCode = 1;
  }
}
