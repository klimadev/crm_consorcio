#!/usr/bin/env node

import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { validarIsolamentoStaging } from "./validar-isolamento-staging.mjs";

const PRODUCAO_PADRAO = "/var/www/crmconsorcio";
const ENTRADAS_COPIADAS = [
  "src",
  "public",
  "prisma",
  "scripts",
  "deploy",
  "tests",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
  "tsconfig.json",
  "next.config.ts",
  "next-env.d.ts",
  "middleware.ts",
  "postcss.config.mjs",
  "eslint.config.mjs",
  ".oxlintrc.json",
  "vitest.config.ts",
];
const ENTRADAS_OBRIGATORIAS = ["package.json", "pnpm-lock.yaml", "src", "prisma"];
const CREDENCIAL_EXTERNA_DESABILITADA = "staging-disabled";

function contem(base, candidato) {
  const relativo = path.relative(base, candidato);
  return relativo === "" || (!relativo.startsWith("..") && !path.isAbsolute(relativo));
}

function sobrepoe(primeiro, segundo) {
  return contem(primeiro, segundo) || contem(segundo, primeiro);
}

async function resolverCaminhoPotencial(caminho) {
  const sufixo = [];
  let existente = caminho;
  while (!fs.existsSync(existente)) {
    const pai = path.dirname(existente);
    if (pai === existente) break;
    sufixo.unshift(path.basename(existente));
    existente = pai;
  }
  return path.join(await fs.promises.realpath(existente), ...sufixo);
}

function deveExcluir(caminhoRelativo) {
  const partes = caminhoRelativo.split(path.sep);
  const nome = path.basename(caminhoRelativo).toLowerCase();
  const normalizado = caminhoRelativo.split(path.sep).join("/");

  // "backup"/"backups" só na raiz (artefatos): dentro de src/ é código do módulo de backup.
  const naRaiz = partes.length === 1;
  const excluido =
    partes.some((parte) => [".git", "node_modules", ".next"].includes(parte)) ||
    (naRaiz && partes.some((parte) => ["backups", "backup"].includes(parte)));
  if (excluido) {
    return true;
  }
  if (partes.some((parte) => [".tmp", "tmp", ".temp", "temp"].includes(parte.toLowerCase()))) {
    return true;
  }
  if (nome.startsWith(".env") || normalizado === "public/uploads" || normalizado.startsWith("public/uploads/")) {
    return true;
  }
  return /\.(?:db|sqlite|sqlite3|wal|shm|bak|bkp|backup)(?:$|[-.])/i.test(nome);
}

async function copiarCodigo(sourceDir, targetDir) {
  for (const entrada of ENTRADAS_OBRIGATORIAS) {
    if (!fs.existsSync(path.join(sourceDir, entrada))) {
      throw new Error(`Entrada obrigatória ausente no source: ${entrada}`);
    }
  }

  for (const entrada of ENTRADAS_COPIADAS) {
    const origem = path.join(sourceDir, entrada);
    if (!fs.existsSync(origem)) continue;

    await fs.promises.cp(origem, path.join(targetDir, entrada), {
      recursive: true,
      filter: (origemAtual) => {
        const relativo = path.relative(sourceDir, origemAtual);
        return relativo !== "" && !deveExcluir(relativo);
      },
    });
  }
}

function gerarEnv(targetDir) {
  const segredo = () => randomBytes(48).toString("base64url");
  const valores = {
    CRM_ENV: "staging",
    CRM_DISABLE_OUTBOUND: "true",
    DATABASE_URL: `file:${path.join(targetDir, "prisma", "dev.db")}`,
    UPLOAD_DIR: path.join(targetDir, "public", "uploads"),
    TMP_DIR: path.join(targetDir, "tmp"),
    PORT: "3334",
    JWT_SECRET: segredo(),
    INTERNAL_AUTOMATION_TOKEN: segredo(),
    MCP_ENABLED: "false",
    MCP_TOOLS_ENABLED: "",
    MCP_MODE: "shadow",
    EVOLUTION_API_URL: "http://127.0.0.1:9",
    EVOLUTION_API_KEY: CREDENCIAL_EXTERNA_DESABILITADA,
    OPENAI_API_KEY: CREDENCIAL_EXTERNA_DESABILITADA,
  };

  return `${Object.entries(valores)
    .map(([chave, valor]) => `${chave}="${valor}"`)
    .join("\n")}\n`;
}

async function instalarDependencias(targetDir) {
  await new Promise((resolve, reject) => {
    const processo = spawn("corepack", ["pnpm", "install", "--frozen-lockfile"], {
      cwd: targetDir,
      env: { ...process.env, CI: "true" },
      stdio: "inherit",
    });
    processo.once("error", reject);
    processo.once("exit", (codigo, sinal) => {
      if (codigo === 0) resolve();
      else reject(new Error(`Instalação de dependências falhou (código=${codigo ?? "null"}, sinal=${sinal ?? "null"}).`));
    });
  });
}

export async function prepararStaging({
  sourceDir,
  targetDir,
  productionDir = PRODUCAO_PADRAO,
  replace = false,
  install = false,
}) {
  if (!path.isAbsolute(targetDir)) throw new Error("O target de staging deve ser um caminho absoluto.");

  const targetInformado = path.resolve(targetDir);
  const target = await resolverCaminhoPotencial(targetInformado);
  const source = await fs.promises.realpath(sourceDir);
  const production = path.resolve(productionDir);
  const productionReal = await fs.promises.realpath(production).catch(() => production);
  const protegidos = new Set([source, production, productionReal]);

  for (const protegido of protegidos) {
    if (sobrepoe(target, protegido)) {
      throw new Error(`O target deve ficar fora do source e da produção: ${protegido}`);
    }
  }

  if (fs.existsSync(targetInformado)) {
    const alvoStat = await fs.promises.lstat(targetInformado);
    if (alvoStat.isSymbolicLink()) throw new Error("O target não pode ser um link simbólico.");
    const targetReal = await fs.promises.realpath(targetInformado);
    for (const protegido of protegidos) {
      if (sobrepoe(targetReal, protegido)) throw new Error("O target real sobrepõe um diretório protegido.");
    }
    const vazio = alvoStat.isDirectory() && (await fs.promises.readdir(targetInformado)).length === 0;
    if (!vazio && !replace) throw new Error("O target não está vazio; use --replace para substituí-lo explicitamente.");
    if (replace) await fs.promises.rm(targetInformado, { recursive: true, force: true });
  }

  await fs.promises.mkdir(target, { recursive: true });
  await copiarCodigo(source, target);
  await fs.promises.mkdir(path.join(target, "prisma"), { recursive: true });
  await fs.promises.mkdir(path.join(target, "public", "uploads"), { recursive: true });
  await fs.promises.mkdir(path.join(target, "tmp"), { recursive: true });
  await fs.promises.writeFile(path.join(target, "prisma", "dev.db"), "", { flag: "wx", mode: 0o600 });
  await fs.promises.writeFile(path.join(target, ".env"), gerarEnv(target), { mode: 0o600 });

  const erros = await validarIsolamentoStaging({ targetDir: target, productionDir });
  if (erros.length > 0) throw new Error(`Staging gerado sem isolamento válido:\n- ${erros.join("\n- ")}`);
  if (install) await instalarDependencias(target);

  return target;
}

function mostrarUso() {
  console.log("Uso: node scripts/preparar-staging.mjs /caminho/absoluto/staging [--replace] [--install]");
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    mostrarUso();
    return;
  }

  const flagsDesconhecidas = args.filter((arg) => arg.startsWith("-") && !["--replace", "--install"].includes(arg));
  const targets = args.filter((arg) => !arg.startsWith("-"));
  if (flagsDesconhecidas.length > 0 || targets.length !== 1) {
    mostrarUso();
    throw new Error("Informe um único target e somente as flags --replace e --install.");
  }

  const sourceDir = fileURLToPath(new URL("..", import.meta.url));
  const target = await prepararStaging({
    sourceDir,
    targetDir: targets[0],
    replace: args.includes("--replace"),
    install: args.includes("--install"),
  });
  console.log(`Staging preparado e validado em ${target}. Nenhum serviço foi instalado ou iniciado.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((erro) => {
    console.error(`Erro ao preparar staging: ${erro.message}`);
    process.exitCode = 1;
  });
}
