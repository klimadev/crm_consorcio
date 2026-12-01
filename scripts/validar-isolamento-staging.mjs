#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PRODUCAO_PADRAO = "/var/www/crmconsorcio";
const CREDENCIAL_EXTERNA_DESABILITADA = "staging-disabled";

function contem(base, candidato) {
  const relativo = path.relative(base, candidato);
  return relativo === "" || (!relativo.startsWith("..") && !path.isAbsolute(relativo));
}

function sobrepoe(primeiro, segundo) {
  return contem(primeiro, segundo) || contem(segundo, primeiro);
}

export function analisarEnv(conteudo) {
  const valores = {};
  for (const linha of conteudo.split(/\r?\n/)) {
    const texto = linha.trim();
    if (!texto || texto.startsWith("#")) continue;
    const correspondencia = texto.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!correspondencia) continue;
    const [, chave, valorBruto] = correspondencia;
    let valor = valorBruto.trim();
    if ((valor.startsWith('"') && valor.endsWith('"')) || (valor.startsWith("'") && valor.endsWith("'"))) {
      valor = valor.slice(1, -1);
    }
    valores[chave] = valor;
  }
  return valores;
}

export async function validarIsolamentoStaging({ targetDir, productionDir = PRODUCAO_PADRAO }) {
  const erros = [];
  if (!path.isAbsolute(targetDir)) return ["O target de staging deve ser um caminho absoluto."];

  const target = path.resolve(targetDir);
  const production = path.resolve(productionDir);
  if (sobrepoe(target, production)) return ["O target de staging sobrepõe o diretório de produção."];

  const targetReal = await fs.promises.realpath(target).catch(() => null);
  const productionReal = await fs.promises.realpath(production).catch(() => production);
  if (!targetReal) return [`Diretório de staging inexistente: ${target}`];
  if (sobrepoe(targetReal, productionReal)) return ["O target real de staging sobrepõe o diretório de produção."];

  const envPath = path.join(target, ".env");
  const envReal = await fs.promises.realpath(envPath).catch(() => null);
  if (!envReal) return [`Arquivo de ambiente ausente: ${envPath}`];
  if (!contem(targetReal, envReal) || sobrepoe(envReal, productionReal)) {
    return ["O arquivo .env de staging não é próprio ou está compartilhado com produção."];
  }
  const envStat = await fs.promises.stat(envReal, { bigint: true }).catch(() => null);
  if (!envStat?.isFile()) return ["O .env de staging deve ser um arquivo regular acessível."];

  const env = analisarEnv(await fs.promises.readFile(envReal, "utf8"));
  if (env.CRM_ENV !== "staging") erros.push('CRM_ENV deve ser exatamente "staging".');
  if (env.CRM_DISABLE_OUTBOUND !== "true") erros.push('CRM_DISABLE_OUTBOUND deve ser "true".');
  if (env.PORT !== "3334") erros.push('PORT deve ser "3334"; a porta 3333 pertence à produção.');
  if (env.MCP_ENABLED !== "false") erros.push('MCP_ENABLED deve ser "false".');
  if ((env.MCP_TOOLS_ENABLED ?? "").trim() !== "") erros.push("MCP_TOOLS_ENABLED deve estar vazio.");
  if (env.MCP_MODE !== "shadow") erros.push('MCP_MODE deve ser "shadow".');
  if (env.EVOLUTION_API_URL !== "http://127.0.0.1:9") {
    erros.push("EVOLUTION_API_URL deve apontar para o endpoint local desabilitado (127.0.0.1:9).");
  }
  if (env.EVOLUTION_API_KEY !== CREDENCIAL_EXTERNA_DESABILITADA) {
    erros.push("EVOLUTION_API_KEY deve conter a credencial inválida de staging.");
  }
  if (env.OPENAI_API_KEY !== CREDENCIAL_EXTERNA_DESABILITADA) {
    erros.push("OPENAI_API_KEY deve conter a credencial inválida de staging.");
  }
  if ((env.JWT_SECRET ?? "").length < 32) erros.push("JWT_SECRET próprio e forte é obrigatório.");
  if ((env.INTERNAL_AUTOMATION_TOKEN ?? "").length < 32) {
    erros.push("INTERNAL_AUTOMATION_TOKEN próprio e forte é obrigatório.");
  }
  if (env.JWT_SECRET && env.JWT_SECRET === env.INTERNAL_AUTOMATION_TOKEN) {
    erros.push("JWT_SECRET e INTERNAL_AUTOMATION_TOKEN devem ser diferentes.");
  }

  async function validarCaminhoProprio(rotulo, caminho) {
    if (!caminho || !path.isAbsolute(caminho)) {
      erros.push(`${rotulo} deve ser um caminho absoluto.`);
      return null;
    }
    const normalizado = path.resolve(caminho);
    if (!contem(target, normalizado) || contem(production, normalizado)) {
      erros.push(`${rotulo} deve ficar dentro do staging e fora da produção.`);
      return normalizado;
    }
    const real = await fs.promises.realpath(normalizado).catch(() => null);
    if (!real) {
      erros.push(`${rotulo} não existe: ${normalizado}`);
      return normalizado;
    }
    if (!contem(targetReal, real) || contem(productionReal, real)) {
      erros.push(`${rotulo} resolve para um caminho compartilhado ou externo ao staging.`);
    }
    return real;
  }

  let databasePath = null;
  if (!env.DATABASE_URL?.startsWith("file:")) {
    erros.push('DATABASE_URL deve usar SQLite com prefixo "file:".');
  } else {
    databasePath = await validarCaminhoProprio("DATABASE_URL", env.DATABASE_URL.slice("file:".length));
  }
  const uploadPath = await validarCaminhoProprio("UPLOAD_DIR", env.UPLOAD_DIR);
  const tmpPath = await validarCaminhoProprio("TMP_DIR", env.TMP_DIR);
  if (databasePath && databasePath === path.join(targetReal, "prisma", "dev.db-wal")) {
    erros.push("DATABASE_URL não pode apontar para um arquivo WAL.");
  }
  if (uploadPath && uploadPath === tmpPath) erros.push("UPLOAD_DIR e TMP_DIR não podem compartilhar o mesmo caminho.");

  const databaseStat = databasePath && contem(targetReal, databasePath)
    ? await fs.promises.stat(databasePath, { bigint: true }).catch(() => null)
    : null;
  if (databasePath && contem(targetReal, databasePath) && !databaseStat?.isFile()) {
    erros.push("DATABASE_URL deve referenciar um arquivo regular acessível no staging.");
  }

  async function statProducao(caminho, rotulo) {
    try {
      return await fs.promises.stat(caminho, { bigint: true });
    } catch (erro) {
      if (erro?.code === "ENOENT") return null;
      erros.push(`Não foi possível validar ${rotulo} protegido (${erro?.code ?? "erro de acesso"}).`);
      return null;
    }
  }

  const productionDatabasePath = path.join(production, "prisma", "dev.db");
  const productionEnvPath = path.join(production, ".env");
  const [productionDatabaseStat, productionEnvStat] = await Promise.all([
    statProducao(productionDatabasePath, "o banco de produção"),
    statProducao(productionEnvPath, "o .env de produção"),
  ]);
  if (databaseStat && productionDatabaseStat &&
      databaseStat.dev === productionDatabaseStat.dev && databaseStat.ino === productionDatabaseStat.ino) {
    erros.push("O banco de staging compartilha o mesmo inode (hard link) do banco de produção.");
  }
  if (productionEnvStat && envStat.dev === productionEnvStat.dev && envStat.ino === productionEnvStat.ino) {
    erros.push("O .env de staging compartilha o mesmo inode (hard link) do .env de produção.");
  }

  if (productionEnvStat) {
    let productionEnv = null;
    try {
      productionEnv = analisarEnv(await fs.promises.readFile(productionEnvPath, "utf8"));
    } catch {
      erros.push("Não foi possível ler o .env de produção para comparar os segredos.");
    }
    if (productionEnv) {
      for (const chave of ["JWT_SECRET", "INTERNAL_AUTOMATION_TOKEN"]) {
        if (productionEnv[chave] === undefined) {
          erros.push(`Não foi possível validar ${chave} contra o .env de produção.`);
        } else if (env[chave] === productionEnv[chave]) {
          erros.push(`${chave} de staging não pode ser igual ao de produção.`);
        }
      }
    }
  }

  return erros;
}

function mostrarUso() {
  console.log("Uso: node scripts/validar-isolamento-staging.mjs /caminho/absoluto/staging");
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    mostrarUso();
    return;
  }
  if (args.length !== 1) {
    mostrarUso();
    throw new Error("Informe exatamente um target de staging.");
  }

  const erros = await validarIsolamentoStaging({ targetDir: args[0] });
  if (erros.length > 0) {
    console.error(`Isolamento de staging inválido:\n- ${erros.join("\n- ")}`);
    process.exitCode = 1;
    return;
  }
  console.log("Isolamento de staging válido. Nenhum serviço foi acessado.");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((erro) => {
    console.error(`Erro ao validar staging: ${erro.message}`);
    process.exitCode = 1;
  });
}
