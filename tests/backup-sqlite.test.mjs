import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { copiarExternamente } from "../scripts/backup-sqlite.mjs";

const executarArquivo = promisify(execFile);
const projeto = fileURLToPath(new URL("../", import.meta.url));
const backupScript = path.join(projeto, "scripts/backup-sqlite.mjs");
const restoreScript = path.join(projeto, "scripts/restore-drill-sqlite.mjs");
const sqlite3 = "/usr/bin/sqlite3";
const gpg = "/usr/bin/gpg";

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

function ambienteBackup(origem, raiz, extras = {}) {
  return {
    ...process.env,
    CRM_DATABASE_PATH: origem,
    CRM_BACKUP_ROOT: raiz,
    CRM_BACKUP_EXTERNAL_DIR: "",
    CRM_BACKUP_GPG_RECIPIENT: "",
    GNUPGHOME: "",
    CRM_BACKUP_NTFY_URL: "",
    CRM_BACKUP_NTFY_TOKEN: "",
    ...extras,
  };
}

async function fazerBackup(origem, raiz, extras = {}) {
  return executar(process.execPath, [backupScript], {
    cwd: projeto,
    env: ambienteBackup(origem, raiz, extras),
  });
}

async function ambienteTemporario(t) {
  const base = await mkdtemp(path.join(tmpdir(), "crm-sqlite-backup-"));
  t.after(() => rm(base, { recursive: true, force: true }));
  const origem = path.join(base, "origem.sqlite3");
  const raiz = path.join(base, "backups");
  await executar(sqlite3, [
    origem,
    "PRAGMA journal_mode=WAL; " +
      "CREATE TABLE Empresa(id TEXT PRIMARY KEY); " +
      "CREATE TABLE Lead(id TEXT PRIMARY KEY, nome TEXT); " +
      "CREATE TABLE _prisma_migrations(id TEXT PRIMARY KEY); " +
      "CREATE TABLE itens(id INTEGER PRIMARY KEY, nome TEXT); " +
      "INSERT INTO itens(nome) VALUES ('original');",
  ]);
  return { base, origem, raiz };
}

async function snapshots(raiz, classe) {
  const arquivos = await readdir(path.join(raiz, classe));
  return arquivos.filter((nome) => nome.endsWith(".sqlite3")).sort();
}

test("backup real gera manifesto, promoções e restore isolado consistente", async (t) => {
  const { base, origem, raiz } = await ambienteTemporario(t);
  const { stdout } = await fazerBackup(origem, raiz);
  const resultado = JSON.parse(stdout);
  const manifesto = JSON.parse(await readFile(resultado.manifest, "utf8"));
  const conteudo = await readFile(resultado.snapshot);
  const hash = createHash("sha256").update(conteudo).digest("hex");

  assert.equal(manifesto.snapshot.sha256, hash);
  assert.equal(manifesto.snapshot.size, conteudo.length);
  assert.equal(manifesto.snapshot.integrity_check, "ok");
  assert.equal(manifesto.external.configured, false);
  assert.equal(manifesto.external.success, null);
  assert.equal((await stat(resultado.snapshot)).mode & 0o777, 0o600);
  assert.equal((await stat(resultado.manifest)).mode & 0o777, 0o600);
  assert.equal((await snapshots(raiz, "daily")).length, 1);
  assert.equal((await snapshots(raiz, "weekly")).length, 1);
  assert.equal((await snapshots(raiz, "monthly")).length, 1);

  await fazerBackup(origem, raiz);
  assert.equal((await snapshots(raiz, "weekly")).length, 1);
  assert.equal((await snapshots(raiz, "monthly")).length, 1);
  assert.equal((await snapshots(raiz, "daily")).length, 2);

  await executar(sqlite3, [origem, "INSERT INTO itens(nome) VALUES ('depois do backup');"]);
  const staging = path.join(base, "staging-restore");
  const restauracao = await executar(process.execPath, [restoreScript, resultado.snapshot, staging], {
    cwd: projeto,
  });
  const restaurado = JSON.parse(restauracao.stdout);
  assert.equal(restaurado.integrity_check, "ok");
  assert.equal(restaurado.required_tables, 3);
  assert.equal(restaurado.sqlite_read_only, "ok");
  const consultaRestaurada = await executar(sqlite3, [
    `${restaurado.restored_path}`,
    "SELECT group_concat(nome, ',') FROM itens ORDER BY id;",
  ]);
  assert.equal(consultaRestaurada.stdout.trim(), "original");
  const consultaOrigem = await executar(sqlite3, [origem, "SELECT count(*) FROM itens;"]);
  assert.equal(consultaOrigem.stdout.trim(), "2");
  assert.equal((await stat(restaurado.restored_path)).mode & 0o777, 0o600);
});

test("retenção mantém 14 diários, 8 semanais e 12 mensais somente após sucesso", async (t) => {
  const { origem, raiz, base } = await ambienteTemporario(t);
  await mkdir(path.join(raiz, "weekly"), { recursive: true });
  await mkdir(path.join(raiz, "monthly"), { recursive: true });

  for (const [classe, quantidade, prefixo] of [
    ["weekly", 9, "crm-weekly-2000-W01"],
    ["monthly", 12, "crm-monthly-2000-01"],
  ]) {
    for (let indice = 0; indice < quantidade; indice += 1) {
      const arquivo = path.join(raiz, classe, `${prefixo}-${indice}.sqlite3`);
      await writeFile(arquivo, "snapshot antigo de teste");
      const data = new Date(2000, 0, indice + 1);
      await utimes(arquivo, data, data);
    }
  }

  for (let indice = 0; indice < 15; indice += 1) {
    await fazerBackup(origem, raiz);
  }
  assert.equal((await snapshots(raiz, "daily")).length, 14);
  assert.equal((await snapshots(raiz, "weekly")).length, 8);
  assert.equal((await snapshots(raiz, "monthly")).length, 12);

  const excedente = path.join(raiz, "daily", "crm-2099-01-01T00-00-00-000Z-extra.sqlite3");
  await writeFile(excedente, "não deve ser removido em uma falha");
  await assert.rejects(fazerBackup(path.join(base, "inexistente.sqlite3"), raiz));
  assert.equal((await snapshots(raiz, "daily")).length, 15);
});

test("configuração externa parcial e lock ativo falham sem produzir snapshot", async (t) => {
  const parcial = await ambienteTemporario(t);
  await assert.rejects(
    fazerBackup(parcial.origem, parcial.raiz, {
      CRM_BACKUP_EXTERNAL_DIR: path.join(parcial.base, "externo"),
    }),
    /parcialmente configurada/,
  );
  await assert.rejects(stat(path.join(parcial.raiz, "daily")));

  const travado = await ambienteTemporario(t);
  const lock = path.join(travado.raiz, ".backup-sqlite.lock");
  await mkdir(lock, { recursive: true });
  await writeFile(
    path.join(lock, "owner.json"),
    JSON.stringify({ pid: process.pid, hostname: (await import("node:os")).hostname() }),
  );
  await assert.rejects(fazerBackup(travado.origem, travado.raiz), /lock ativo/);
  await assert.rejects(stat(path.join(travado.raiz, "daily")));
});

test("destino externo precisa existir e estar em dispositivo diferente", async (t) => {
  const { base, origem, raiz } = await ambienteTemporario(t);
  const externo = path.join(base, "storage-mesmo-dispositivo");
  const gnupg = path.join(base, "gnupg-sem-chaves");
  await mkdir(externo);
  await mkdir(gnupg);
  const configuracao = {
    CRM_BACKUP_EXTERNAL_DIR: externo,
    CRM_BACKUP_GPG_RECIPIENT: "backup@example.invalid",
    GNUPGHOME: gnupg,
  };
  await assert.rejects(fazerBackup(origem, raiz, configuracao), /dispositivo\/mount diferente/);
  await assert.rejects(stat(path.join(raiz, "daily")));

  await rm(externo, { recursive: true });
  await assert.rejects(fazerBackup(origem, raiz, configuracao), /ENOENT/);
  await assert.rejects(stat(externo));
});

test("promoção existente sem manifesto bloqueia backup e retenção", async (t) => {
  const { origem, raiz } = await ambienteTemporario(t);
  await fazerBackup(origem, raiz);
  const [semanal] = await snapshots(raiz, "weekly");
  const caminhoSemanal = path.join(raiz, "weekly", semanal);
  const hashSemanal = createHash("sha256").update(await readFile(caminhoSemanal)).digest("hex");
  await rm(caminhoSemanal.replace(/\.sqlite3$/, ".json"));
  for (let indice = 0; indice < 14; indice += 1) {
    await writeFile(
      path.join(raiz, "daily", `crm-2000-01-01T00-00-00-000Z-${indice}.sqlite3`),
      "antigo preservado",
    );
  }

  await assert.rejects(fazerBackup(origem, raiz), /sem manifesto JSON válido/);
  assert.equal((await snapshots(raiz, "daily")).length, 16);
  assert.equal((await snapshots(raiz, "weekly")).length, 1);
  assert.equal((await snapshots(raiz, "monthly")).length, 1);
  assert.equal(createHash("sha256").update(await readFile(caminhoSemanal)).digest("hex"), hashSemanal);
});

test("backup e restore rejeitam banco SQLite sem schema CRM", async (t) => {
  const { base, origem, raiz } = await ambienteTemporario(t);
  const outro = path.join(base, "outro-app.sqlite3");
  await executar(sqlite3, [outro, "CREATE TABLE itens(id INTEGER PRIMARY KEY);"]);
  await assert.rejects(fazerBackup(outro, raiz), /Schema CRM obrigatório ausente/);
  await assert.rejects(stat(path.join(raiz, "daily")));

  const conteudo = await readFile(outro);
  await writeFile(path.join(base, "outro-app.json"), JSON.stringify({
    database: { path: origem },
    snapshot: {
      path: path.basename(outro),
      size: conteudo.length,
      sha256: createHash("sha256").update(conteudo).digest("hex"),
    },
  }));
  await assert.rejects(
    executar(process.execPath, [restoreScript, outro, path.join(base, "staging-invalido")], {
      cwd: projeto,
    }),
    /Schema CRM obrigatório ausente/,
  );
});

test("cópia GPG isolada inclui snapshot e manifesto portátil restaurável", async (t) => {
  const { base, origem, raiz } = await ambienteTemporario(t);
  const gnupg = path.join(base, "gnupg");
  const externo = path.join(base, "storage-externo");
  await mkdir(gnupg, { mode: 0o700 });
  await mkdir(externo, { mode: 0o700 });
  await chmod(gnupg, 0o700);
  const configuracaoChave = path.join(base, "gerar-chave.gpg");
  await writeFile(
    configuracaoChave,
    [
      "Key-Type: RSA",
      "Key-Length: 2048",
      "Name-Real: Teste Backup CRM",
      "Name-Email: backup@example.invalid",
      "Expire-Date: 0",
      "%no-protection",
      "%commit",
      "",
    ].join("\n"),
  );
  await executar(gpg, ["--batch", "--homedir", gnupg, "--generate-key", configuracaoChave], {
    env: { ...process.env, GNUPGHOME: gnupg },
  });

  const { stdout } = await fazerBackup(origem, raiz);
  const resultado = JSON.parse(stdout);
  const manifesto = JSON.parse(await readFile(resultado.manifest, "utf8"));
  const copia = await copiarExternamente(resultado.snapshot, manifesto, {
    diretorio: externo,
    destinatario: "backup@example.invalid",
    gnupgHome: gnupg,
  });
  assert.ok((await stat(copia.path)).size > 0);
  assert.ok((await stat(copia.manifest_path)).size > 0);
  assert.ok(copia.path.endsWith(".sqlite3.gpg"));
  assert.ok(copia.manifest_path.endsWith(".json.gpg"));

  const [snapshotDescriptografado, manifestoDescriptografado] = await Promise.all([
    executarArquivo(gpg, ["--batch", "--yes", "--homedir", gnupg, "--decrypt", copia.path], {
      encoding: "buffer",
      maxBuffer: 10 * 1024 * 1024,
    }),
    executarArquivo(
      gpg,
      ["--batch", "--yes", "--homedir", gnupg, "--decrypt", copia.manifest_path],
      { encoding: "buffer", maxBuffer: 10 * 1024 * 1024 },
    ),
  ]);
  const hashExterno = createHash("sha256").update(snapshotDescriptografado.stdout).digest("hex");
  assert.equal(hashExterno, manifesto.snapshot.sha256);
  const manifestoPortatil = JSON.parse(manifestoDescriptografado.stdout.toString("utf8"));
  assert.equal(manifestoPortatil.snapshot.path, path.basename(resultado.snapshot));
  assert.equal(manifesto.snapshot.path, resultado.snapshot);
  assert.equal(manifestoPortatil.external.manifest_path, path.basename(copia.manifest_path));

  const download = path.join(base, "download-externo");
  const staging = path.join(base, "staging-externo");
  await mkdir(download);
  const snapshotBaixado = path.join(download, path.basename(resultado.snapshot));
  await writeFile(snapshotBaixado, snapshotDescriptografado.stdout, { mode: 0o600 });
  await writeFile(
    path.join(download, path.basename(resultado.manifest)),
    manifestoDescriptografado.stdout,
    { mode: 0o600 },
  );
  const restauracao = await executar(process.execPath, [restoreScript, snapshotBaixado, staging], {
    cwd: projeto,
  });
  assert.equal(JSON.parse(restauracao.stdout).sqlite_read_only, "ok");
});

test("falha envia alerta somente para a URL ntfy configurada", async (t) => {
  const { base, raiz } = await ambienteTemporario(t);
  const alertas = [];
  const servidor = createServer(async (requisicao, resposta) => {
    let corpo = "";
    for await (const parte of requisicao) corpo += parte;
    alertas.push({ url: requisicao.url, corpo });
    resposta.writeHead(200);
    resposta.end("ok");
  });
  await new Promise((resolve) => servidor.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => servidor.close(resolve)));
  const endereco = servidor.address();
  const url = `http://127.0.0.1:${endereco.port}/topico-teste`;

  await assert.rejects(
    fazerBackup(path.join(base, "ausente.sqlite3"), raiz, { CRM_BACKUP_NTFY_URL: url }),
  );
  assert.equal(alertas.length, 1);
  assert.equal(alertas[0].url, "/topico-teste");
  assert.match(alertas[0].corpo, /Falha no backup SQLite/);
});
