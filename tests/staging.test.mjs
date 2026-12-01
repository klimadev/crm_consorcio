import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { prepararStaging } from "../scripts/preparar-staging.mjs";
import { analisarEnv, validarIsolamentoStaging } from "../scripts/validar-isolamento-staging.mjs";

const validatorPath = fileURLToPath(new URL("../scripts/validar-isolamento-staging.mjs", import.meta.url));

async function diretorioTemporario(t) {
  const diretorio = await fs.promises.mkdtemp(path.join(os.tmpdir(), "crm-staging-test-"));
  t.after(() => fs.promises.rm(diretorio, { recursive: true, force: true }));
  return diretorio;
}

async function criarSource(base) {
  const source = path.join(base, "source");
  await fs.promises.mkdir(path.join(source, "src"), { recursive: true });
  await fs.promises.mkdir(path.join(source, "public", "uploads"), { recursive: true });
  await fs.promises.mkdir(path.join(source, "prisma", "backups"), { recursive: true });
  await fs.promises.mkdir(path.join(source, "node_modules", "pacote"), { recursive: true });
  await fs.promises.mkdir(path.join(source, ".next"), { recursive: true });
  await fs.promises.mkdir(path.join(source, ".git"), { recursive: true });
  await fs.promises.mkdir(path.join(source, ".tmp"), { recursive: true });
  await fs.promises.writeFile(path.join(source, "package.json"), '{"name":"fixture"}\n');
  await fs.promises.writeFile(path.join(source, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
  await fs.promises.writeFile(path.join(source, "src", "app.ts"), "export const fixture = true;\n");
  await fs.promises.writeFile(path.join(source, "public", "logo.svg"), "<svg />\n");
  await fs.promises.writeFile(path.join(source, "public", "uploads", "privado.pdf"), "nao copiar");
  await fs.promises.writeFile(path.join(source, "prisma", "schema.prisma"), "datasource db {}\n");
  await fs.promises.writeFile(path.join(source, "prisma", "dev.db"), "producao");
  await fs.promises.writeFile(path.join(source, "prisma", "dev.db-wal"), "wal");
  await fs.promises.writeFile(path.join(source, "prisma", "dev.db-shm"), "shm");
  await fs.promises.writeFile(path.join(source, "prisma", "dev.db.bak-20261126"), "backup");
  await fs.promises.writeFile(path.join(source, "prisma", "backups", "dev.sqlite"), "backup");
  await fs.promises.writeFile(path.join(source, ".env"), "JWT_SECRET=nao-copiar\n");
  await fs.promises.writeFile(path.join(source, ".env.local"), "JWT_SECRET=nao-copiar\n");
  await fs.promises.writeFile(path.join(source, "node_modules", "pacote", "index.js"), "nao copiar");
  await fs.promises.writeFile(path.join(source, ".next", "BUILD_ID"), "nao copiar");
  await fs.promises.writeFile(path.join(source, ".git", "config"), "nao copiar");
  await fs.promises.writeFile(path.join(source, ".tmp", "cache"), "nao copiar");
  return source;
}

async function criarFixtureValida(base) {
  const target = path.join(base, "staging");
  await fs.promises.mkdir(path.join(target, "prisma"), { recursive: true });
  await fs.promises.mkdir(path.join(target, "public", "uploads"), { recursive: true });
  await fs.promises.mkdir(path.join(target, "tmp"), { recursive: true });
  await fs.promises.writeFile(path.join(target, "prisma", "dev.db"), "");
  const segredo = () => randomBytes(48).toString("base64url");
  const env = {
    CRM_ENV: "staging",
    CRM_DISABLE_OUTBOUND: "true",
    DATABASE_URL: `file:${path.join(target, "prisma", "dev.db")}`,
    UPLOAD_DIR: path.join(target, "public", "uploads"),
    TMP_DIR: path.join(target, "tmp"),
    PORT: "3334",
    JWT_SECRET: segredo(),
    INTERNAL_AUTOMATION_TOKEN: segredo(),
    MCP_ENABLED: "false",
    MCP_TOOLS_ENABLED: "",
    MCP_MODE: "shadow",
    EVOLUTION_API_URL: "http://127.0.0.1:9",
    EVOLUTION_API_KEY: "staging-disabled",
    OPENAI_API_KEY: "staging-disabled",
  };
  await fs.promises.writeFile(
    path.join(target, ".env"),
    `${Object.entries(env).map(([chave, valor]) => `${chave}="${valor}"`).join("\n")}\n`,
  );
  return { target, env };
}

async function gravarEnv(target, env) {
  await fs.promises.writeFile(
    path.join(target, ".env"),
    `${Object.entries(env).map(([chave, valor]) => `${chave}="${valor}"`).join("\n")}\n`,
  );
}

test("preparo copia somente código e cria recursos isolados", async (t) => {
  const base = await diretorioTemporario(t);
  const source = await criarSource(base);
  const target = path.join(base, "staging");

  await prepararStaging({ sourceDir: source, targetDir: target, productionDir: path.join(base, "production") });

  assert.equal(fs.existsSync(path.join(target, "src", "app.ts")), true);
  assert.equal(fs.existsSync(path.join(target, "public", "logo.svg")), true);
  assert.equal(fs.existsSync(path.join(target, "prisma", "schema.prisma")), true);
  for (const excluido of [
    ".env.local",
    ".git",
    ".next",
    ".tmp",
    "node_modules",
    "prisma/dev.db-wal",
    "prisma/dev.db-shm",
    "prisma/dev.db.bak-20261126",
    "prisma/backups",
  ]) {
    assert.equal(fs.existsSync(path.join(target, excluido)), false, excluido);
  }
  assert.equal(fs.readFileSync(path.join(target, "prisma", "dev.db"), "utf8"), "");
  assert.deepEqual(fs.readdirSync(path.join(target, "public", "uploads")), []);
  assert.deepEqual(fs.readdirSync(path.join(target, "tmp")), []);

  const env = analisarEnv(fs.readFileSync(path.join(target, ".env"), "utf8"));
  assert.equal(env.DATABASE_URL, `file:${path.join(target, "prisma", "dev.db")}`);
  assert.equal(env.CRM_DISABLE_OUTBOUND, "true");
  assert.equal(env.MCP_ENABLED, "false");
  assert.equal(env.MCP_TOOLS_ENABLED, "");
  assert.equal(env.MCP_MODE, "shadow");
  assert.notEqual(env.JWT_SECRET, "nao-copiar");
  assert.notEqual(env.JWT_SECRET, env.INTERNAL_AUTOMATION_TOKEN);
  assert.deepEqual(await validarIsolamentoStaging({ targetDir: target, productionDir: path.join(base, "production") }), []);
});

test("preparo protege source e recusa target não vazio sem replace", async (t) => {
  const base = await diretorioTemporario(t);
  const source = await criarSource(base);
  const target = path.join(base, "staging");
  await fs.promises.mkdir(target);
  await fs.promises.writeFile(path.join(target, "existente"), "preservar");

  await assert.rejects(prepararStaging({ sourceDir: source, targetDir: target }), /não está vazio/);
  assert.equal(fs.readFileSync(path.join(target, "existente"), "utf8"), "preservar");
  await assert.rejects(prepararStaging({ sourceDir: source, targetDir: path.join(source, "staging") }), /fora do source/);
  await assert.rejects(prepararStaging({ sourceDir: source, targetDir: "staging-relativo" }), /absoluto/);

  await prepararStaging({ sourceDir: source, targetDir: target, productionDir: path.join(base, "production"), replace: true });
  assert.equal(fs.existsSync(path.join(target, "existente")), false);
  assert.equal(fs.existsSync(path.join(target, "src", "app.ts")), true);
});

test("validator rejeita cada quebra de isolamento em fixtures temporárias", async (t) => {
  const casos = [
    ["ambiente de produção", { CRM_ENV: "production" }, /CRM_ENV/],
    ["outbound habilitado", { CRM_DISABLE_OUTBOUND: "false" }, /CRM_DISABLE_OUTBOUND/],
    ["porta de produção", { PORT: "3333" }, /PORT/],
    ["MCP habilitado", { MCP_ENABLED: "true" }, /MCP_ENABLED/],
    ["tools MCP habilitadas", { MCP_TOOLS_ENABLED: "leads.read" }, /MCP_TOOLS_ENABLED/],
    ["modo MCP de escrita", { MCP_MODE: "full_write" }, /MCP_MODE/],
    ["uploads compartilhados", { UPLOAD_DIR: "/var/www/crmconsorcio/public/uploads" }, /UPLOAD_DIR/],
    ["tmp compartilhado", { TMP_DIR: "/var/www/crmconsorcio/tmp" }, /TMP_DIR/],
    ["banco de produção", { DATABASE_URL: "file:/var/www/crmconsorcio/prisma/dev.db" }, /DATABASE_URL/],
    ["credencial Evolution válida", { EVOLUTION_API_KEY: "chave-real" }, /EVOLUTION_API_KEY/],
    ["credencial OpenAI válida", { OPENAI_API_KEY: "sk-real" }, /OPENAI_API_KEY/],
  ];

  for (const [nome, alteracao, erroEsperado] of casos) {
    await t.test(nome, async (t) => {
      const base = await diretorioTemporario(t);
      const { target, env } = await criarFixtureValida(base);
      await gravarEnv(target, { ...env, ...alteracao });
      const productionDir = path.join(base, "production");
      const erros = await validarIsolamentoStaging({ targetDir: target, productionDir });
      assert.ok(erros.some((erro) => erroEsperado.test(erro)), erros.join("\n"));
    });
  }
});

test("validator exige banco de staging como arquivo regular", async (t) => {
  const base = await diretorioTemporario(t);
  const { target } = await criarFixtureValida(base);
  const databasePath = path.join(target, "prisma", "dev.db");
  await fs.promises.rm(databasePath);
  await fs.promises.mkdir(databasePath);

  const erros = await validarIsolamentoStaging({ targetDir: target, productionDir: path.join(base, "production") });
  assert.ok(erros.some((erro) => /arquivo regular/.test(erro)), erros.join("\n"));
});

test("validator rejeita hard link real do banco de produção", async (t) => {
  const base = await diretorioTemporario(t);
  const { target } = await criarFixtureValida(base);
  const productionDir = path.join(base, "production");
  const productionDatabase = path.join(productionDir, "prisma", "dev.db");
  const stagingDatabase = path.join(target, "prisma", "dev.db");
  await fs.promises.mkdir(path.dirname(productionDatabase), { recursive: true });
  await fs.promises.writeFile(productionDatabase, "fixture");
  await fs.promises.rm(stagingDatabase);
  await fs.promises.link(productionDatabase, stagingDatabase);

  const erros = await validarIsolamentoStaging({ targetDir: target, productionDir });
  assert.ok(erros.some((erro) => /banco.*mesmo inode.*hard link/.test(erro)), erros.join("\n"));
});

test("validator rejeita hard link real do .env de produção", async (t) => {
  const base = await diretorioTemporario(t);
  const { target, env } = await criarFixtureValida(base);
  const productionDir = path.join(base, "production");
  await fs.promises.mkdir(productionDir, { recursive: true });
  await gravarEnv(productionDir, env);
  await fs.promises.rm(path.join(target, ".env"));
  await fs.promises.link(path.join(productionDir, ".env"), path.join(target, ".env"));

  const erros = await validarIsolamentoStaging({ targetDir: target, productionDir });
  assert.ok(erros.some((erro) => /\.env.*mesmo inode.*hard link/.test(erro)), erros.join("\n"));
});

test("validator rejeita segredos compartilhados sem expor valores", async (t) => {
  for (const chave of ["JWT_SECRET", "INTERNAL_AUTOMATION_TOKEN"]) {
    await t.test(chave, async (t) => {
      const base = await diretorioTemporario(t);
      const { target, env } = await criarFixtureValida(base);
      const productionDir = path.join(base, "production");
      await fs.promises.mkdir(productionDir, { recursive: true });
      await gravarEnv(productionDir, env);

      const erros = await validarIsolamentoStaging({ targetDir: target, productionDir });
      assert.ok(erros.some((erro) => erro.includes(`${chave} de staging não pode ser igual`)), erros.join("\n"));
      assert.equal(erros.join("\n").includes(env[chave]), false);
    });
  }
});

test("CLI do validator falha quando .env da fixture está ausente", async (t) => {
  const base = await diretorioTemporario(t);
  const target = path.join(base, "staging");
  await fs.promises.mkdir(target);
  const resultado = spawnSync(process.execPath, [validatorPath, target], { encoding: "utf8" });

  assert.equal(resultado.status, 1);
  assert.match(resultado.stderr, /Arquivo de ambiente ausente/);
});
