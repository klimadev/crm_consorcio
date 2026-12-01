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
  writeFile,
} from "node:fs/promises";
import { hostname } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SQLITE3 = "/usr/bin/sqlite3";
const GPG = "/usr/bin/gpg";
const RETENCAO = { daily: 14, weekly: 8, monthly: 12 };
const PREFIXOS = {
  daily: /^crm-\d{4}-\d{2}-\d{2}T/,
  weekly: /^crm-weekly-\d{4}-W\d{2}-/,
  monthly: /^crm-monthly-\d{4}-\d{2}-/,
};

function mensagemErro(erro) {
  return erro instanceof Error ? erro.message : String(erro);
}

function executar(comando, argumentos) {
  return new Promise((resolve, reject) => {
    const processo = spawn(comando, argumentos, {
      stdio: ["ignore", "pipe", "pipe"],
    });
    const saida = [];
    const erro = [];

    processo.stdout.on("data", (parte) => saida.push(parte));
    processo.stderr.on("data", (parte) => erro.push(parte));
    processo.on("error", (falha) => {
      reject(new Error(`Não foi possível executar ${path.basename(comando)}: ${falha.message}`));
    });
    processo.on("close", (codigo) => {
      const stdout = Buffer.concat(saida).toString("utf8");
      const stderr = Buffer.concat(erro).toString("utf8").trim();
      if (codigo !== 0) {
        reject(
          new Error(
            `${path.basename(comando)} terminou com código ${codigo}${stderr ? `: ${stderr}` : ""}`,
          ),
        );
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

function uriSomenteLeitura(caminho) {
  const uri = pathToFileURL(caminho);
  uri.searchParams.set("mode", "ro");
  return uri.href;
}

async function sqliteSomenteLeitura(caminho, sql) {
  return executar(SQLITE3, ["-batch", "-noheader", uriSomenteLeitura(caminho), sql]);
}

async function validarIntegridade(caminho) {
  const { stdout } = await sqliteSomenteLeitura(caminho, "PRAGMA integrity_check;");
  if (stdout.trim() !== "ok") {
    throw new Error(`PRAGMA integrity_check falhou: ${stdout.trim() || "sem resposta"}`);
  }
}

async function validarSchemaCrm(caminho) {
  const { stdout } = await sqliteSomenteLeitura(
    caminho,
    "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name IN ('Empresa', 'Lead', '_prisma_migrations');",
  );
  if (stdout.trim() !== "3") {
    throw new Error("Schema CRM obrigatório ausente: Empresa, Lead e _prisma_migrations.");
  }
}

async function validarSnapshot(caminho) {
  await validarIntegridade(caminho);
  await validarSchemaCrm(caminho);
}

async function sha256(caminho) {
  const hash = createHash("sha256");
  const fluxo = createReadStream(caminho);
  for await (const parte of fluxo) hash.update(parte);
  return hash.digest("hex");
}

function caminhoAbsolutoObrigatorio(nome) {
  const valor = process.env[nome]?.trim();
  if (!valor) throw new Error(`${nome} é obrigatório.`);
  if (!path.isAbsolute(valor)) throw new Error(`${nome} deve ser um caminho absoluto.`);
  return path.normalize(valor);
}

function contem(pai, filho) {
  const relativo = path.relative(pai, filho);
  return (
    relativo === "" ||
    (relativo !== ".." && !relativo.startsWith(`..${path.sep}`) && !path.isAbsolute(relativo))
  );
}

async function prepararRaizBackup() {
  const raizConfigurada = caminhoAbsolutoObrigatorio("CRM_BACKUP_ROOT");
  const webroot = await realpath(process.cwd());
  await mkdir(raizConfigurada, { recursive: true, mode: 0o700 });
  const raiz = await realpath(raizConfigurada);
  if (contem(webroot, raiz)) {
    throw new Error("CRM_BACKUP_ROOT deve ficar fora do webroot.");
  }
  return raiz;
}

async function prepararOrigem() {
  const origemConfigurada = caminhoAbsolutoObrigatorio("CRM_DATABASE_PATH");
  const origem = await realpath(origemConfigurada);
  const informacoes = await stat(origem);
  if (!informacoes.isFile()) throw new Error("CRM_DATABASE_PATH não aponta para um arquivo.");
  await validarSchemaCrm(origem);
  return origem;
}

function configurarAlerta() {
  const urlBruta = process.env.CRM_BACKUP_NTFY_URL?.trim();
  const token = process.env.CRM_BACKUP_NTFY_TOKEN?.trim();
  if (!urlBruta) {
    if (token) throw new Error("CRM_BACKUP_NTFY_TOKEN exige CRM_BACKUP_NTFY_URL.");
    return null;
  }

  const url = new URL(urlBruta);
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error("CRM_BACKUP_NTFY_URL deve usar HTTP ou HTTPS.");
  }
  return { url: url.href, token };
}

async function enviarAlerta(configuracao, erro) {
  if (!configuracao) return;
  try {
    const resposta = await fetch(configuracao.url, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        ...(configuracao.token ? { Authorization: `Bearer ${configuracao.token}` } : {}),
      },
      body: `Falha no backup SQLite do CRM: ${mensagemErro(erro)}`,
      signal: AbortSignal.timeout(10_000),
    });
    if (!resposta.ok) throw new Error(`ntfy respondeu HTTP ${resposta.status}`);
  } catch (falhaAlerta) {
    console.error(`Falha ao enviar alerta ntfy: ${mensagemErro(falhaAlerta)}`);
  }
}

async function configurarCopiaExterna(raizBackup) {
  const diretorioConfigurado = process.env.CRM_BACKUP_EXTERNAL_DIR?.trim();
  const destinatario = process.env.CRM_BACKUP_GPG_RECIPIENT?.trim();
  const gnupgConfigurado = process.env.GNUPGHOME?.trim();
  if (!diretorioConfigurado && !destinatario) return { configured: false };
  if (!diretorioConfigurado || !destinatario || !gnupgConfigurado) {
    throw new Error(
      "Cópia externa parcialmente configurada: CRM_BACKUP_EXTERNAL_DIR, " +
        "CRM_BACKUP_GPG_RECIPIENT e GNUPGHOME são obrigatórios juntos.",
    );
  }
  if (!path.isAbsolute(diretorioConfigurado) || !path.isAbsolute(gnupgConfigurado)) {
    throw new Error("CRM_BACKUP_EXTERNAL_DIR e GNUPGHOME devem ser caminhos absolutos.");
  }

  const webroot = await realpath(process.cwd());
  const [diretorio, gnupgHome] = await Promise.all([
    realpath(diretorioConfigurado),
    realpath(gnupgConfigurado),
  ]);
  const [infoWebroot, infoBackup, infoExterno, infoGnupg] = await Promise.all([
    stat(webroot),
    stat(raizBackup),
    stat(diretorio),
    stat(gnupgHome),
  ]);
  if (!infoExterno.isDirectory() || !infoGnupg.isDirectory()) {
    throw new Error("CRM_BACKUP_EXTERNAL_DIR e GNUPGHOME devem ser diretórios existentes.");
  }
  if (
    contem(webroot, diretorio) ||
    contem(raizBackup, diretorio) ||
    contem(diretorio, raizBackup)
  ) {
    throw new Error(
      "CRM_BACKUP_EXTERNAL_DIR deve ficar fora do webroot e ser separado de CRM_BACKUP_ROOT.",
    );
  }
  if (infoExterno.dev === infoWebroot.dev || infoExterno.dev === infoBackup.dev) {
    throw new Error(
      "CRM_BACKUP_EXTERNAL_DIR deve estar em dispositivo/mount diferente do webroot e do backup.",
    );
  }
  return { configured: true, diretorio, destinatario, gnupgHome };
}

async function adquirirLock(raiz) {
  const diretorioLock = path.join(raiz, ".backup-sqlite.lock");
  const proprietario = { pid: process.pid, hostname: hostname(), criado_em: new Date().toISOString() };

  try {
    await mkdir(diretorioLock, { mode: 0o700 });
  } catch (erro) {
    if (erro.code !== "EEXIST") throw erro;
    let existente = null;
    try {
      existente = JSON.parse(await readFile(path.join(diretorioLock, "owner.json"), "utf8"));
    } catch {
      // Um lock recém-criado pode ainda não ter owner.json; nesse caso ele é considerado ativo.
    }

    let ativo = true;
    if (existente?.hostname === hostname() && Number.isInteger(existente?.pid)) {
      try {
        process.kill(existente.pid, 0);
      } catch (falha) {
        if (falha.code === "ESRCH") ativo = false;
      }
    }
    if (ativo) throw new Error("Outro backup SQLite está em execução (lock ativo).");

    await rm(diretorioLock, { recursive: true, force: true });
    await mkdir(diretorioLock, { mode: 0o700 });
  }

  try {
    await writeFile(path.join(diretorioLock, "owner.json"), JSON.stringify(proprietario), {
      flag: "wx",
      mode: 0o600,
    });
  } catch (erro) {
    await rm(diretorioLock, { recursive: true, force: true });
    throw erro;
  }

  return () => rm(diretorioLock, { recursive: true, force: true });
}

function nomeDiario(data) {
  const carimbo = data.toISOString().replaceAll(":", "-").replaceAll(".", "-");
  return `crm-${carimbo}-${randomUUID()}.sqlite3`;
}

function semanaIso(data) {
  const referencia = new Date(Date.UTC(data.getUTCFullYear(), data.getUTCMonth(), data.getUTCDate()));
  referencia.setUTCDate(referencia.getUTCDate() + 4 - (referencia.getUTCDay() || 7));
  const inicioAno = Date.UTC(referencia.getUTCFullYear(), 0, 1);
  const semana = Math.ceil(((referencia.getTime() - inicioAno) / 86_400_000 + 1) / 7);
  return `${referencia.getUTCFullYear()}-W${String(semana).padStart(2, "0")}`;
}

function caminhoManifesto(caminhoSnapshot) {
  return caminhoSnapshot.replace(/\.sqlite3$/, ".json");
}

async function escreverManifesto(manifesto) {
  const destino = caminhoManifesto(manifesto.snapshot.path);
  const temporario = path.join(path.dirname(destino), `.${randomUUID()}.json.tmp`);
  try {
    await writeFile(temporario, `${JSON.stringify(manifesto, null, 2)}\n`, {
      flag: "wx",
      mode: 0o600,
    });
    await rename(temporario, destino);
    await chmod(destino, 0o600);
  } finally {
    await rm(temporario, { force: true });
  }
}

async function listarSnapshots(diretorio, classe) {
  const entradas = await readdir(diretorio, { withFileTypes: true });
  const snapshots = [];
  for (const entrada of entradas) {
    if (!entrada.isFile() || !PREFIXOS[classe].test(entrada.name) || !entrada.name.endsWith(".sqlite3")) {
      continue;
    }
    const caminho = path.join(diretorio, entrada.name);
    const informacoes = await stat(caminho);
    snapshots.push({ caminho, nome: entrada.name, mtimeMs: informacoes.mtimeMs });
  }
  return snapshots.sort((a, b) => b.mtimeMs - a.mtimeMs || b.nome.localeCompare(a.nome));
}

async function validarSnapshotManifestado(caminho) {
  let manifesto;
  try {
    manifesto = JSON.parse(await readFile(caminhoManifesto(caminho), "utf8"));
  } catch (erro) {
    throw new Error(`Promoção existente sem manifesto JSON válido: ${mensagemErro(erro)}`);
  }
  if (
    !manifesto.snapshot?.path ||
    !manifesto.snapshot?.sha256 ||
    !Number.isSafeInteger(manifesto.snapshot?.size)
  ) {
    throw new Error("Promoção existente com manifesto incompleto.");
  }
  const declarado = await realpath(path.resolve(path.dirname(caminho), manifesto.snapshot.path));
  if (declarado !== caminho) throw new Error("Manifesto da promoção pertence a outro snapshot.");
  if ((await stat(caminho)).size !== manifesto.snapshot.size) {
    throw new Error("Tamanho divergente na promoção existente.");
  }
  if ((await sha256(caminho)) !== manifesto.snapshot.sha256) {
    throw new Error("SHA-256 divergente na promoção existente.");
  }
  await validarSnapshot(caminho);
}

async function promover(classe, periodo, origem, manifestoDiario, diretorio) {
  const existentes = await listarSnapshots(diretorio, classe);
  const existente = existentes.find(({ nome }) => nome.startsWith(`crm-${classe}-${periodo}-`));
  if (existente) {
    await validarSnapshotManifestado(existente.caminho);
    return { class: classe, path: existente.caminho, created: false };
  }

  const nome = `crm-${classe}-${periodo}-${randomUUID()}.sqlite3`;
  const destino = path.join(diretorio, nome);
  const temporario = path.join(diretorio, `.${randomUUID()}.sqlite3.tmp`);
  try {
    await copyFile(origem, temporario, constantesFs.COPYFILE_EXCL);
    await chmod(temporario, 0o600);
    if ((await sha256(temporario)) !== manifestoDiario.snapshot.sha256) {
      throw new Error(`SHA-256 divergente na promoção ${classe}.`);
    }
    await validarSnapshot(temporario);
    await rename(temporario, destino);
    await chmod(destino, 0o600);

    const manifesto = {
      ...manifestoDiario,
      promoted_at: new Date().toISOString(),
      promoted_from: origem,
      promotions: [],
      snapshot: { ...manifestoDiario.snapshot, class: classe, path: destino },
      external: { configured: false, success: null, error: null, path: null, manifest_path: null },
    };
    await escreverManifesto(manifesto);
    return { class: classe, path: destino, created: true };
  } finally {
    await rm(temporario, { force: true });
  }
}

async function criptografarECopiar(origem, destino, configuracao) {
  const temporarioCriptografado = path.join(path.dirname(origem), `.${randomUUID()}.gpg.tmp`);
  const temporarioExterno = path.join(configuracao.diretorio, `.${randomUUID()}.gpg.tmp`);
  try {
    await executar(GPG, [
      "--batch",
      "--yes",
      "--homedir",
      configuracao.gnupgHome,
      "--trust-model",
      "always",
      "--recipient",
      configuracao.destinatario,
      "--output",
      temporarioCriptografado,
      "--encrypt",
      origem,
    ]);
    await chmod(temporarioCriptografado, 0o600);
    await copyFile(temporarioCriptografado, temporarioExterno, constantesFs.COPYFILE_EXCL);
    await chmod(temporarioExterno, 0o600);
    await rename(temporarioExterno, destino);
    const informacoes = await stat(destino);
    if (!informacoes.isFile() || informacoes.size === 0) {
      throw new Error("A cópia externa criptografada está vazia.");
    }
    return { path: destino, size: informacoes.size };
  } finally {
    await rm(temporarioCriptografado, { force: true });
    await rm(temporarioExterno, { force: true });
  }
}

export async function copiarExternamente(origem, manifesto, configuracao) {
  const destinoSnapshot = path.join(configuracao.diretorio, `${path.basename(origem)}.gpg`);
  const destinoManifesto = path.join(
    configuracao.diretorio,
    `${path.basename(caminhoManifesto(origem))}.gpg`,
  );
  const temporarioManifesto = path.join(path.dirname(origem), `.${randomUUID()}.json.tmp`);

  try {
    const snapshotCopiado = await criptografarECopiar(origem, destinoSnapshot, configuracao);
    const manifestoPortatil = {
      ...manifesto,
      promotions: [],
      snapshot: { ...manifesto.snapshot, path: path.basename(origem) },
      external: {
        configured: true,
        success: true,
        error: null,
        path: path.basename(destinoSnapshot),
        manifest_path: path.basename(destinoManifesto),
      },
    };
    await writeFile(temporarioManifesto, `${JSON.stringify(manifestoPortatil, null, 2)}\n`, {
      flag: "wx",
      mode: 0o600,
    });
    const manifestoCopiado = await criptografarECopiar(
      temporarioManifesto,
      destinoManifesto,
      configuracao,
    );
    return {
      path: snapshotCopiado.path,
      size: snapshotCopiado.size,
      manifest_path: manifestoCopiado.path,
      manifest_size: manifestoCopiado.size,
    };
  } catch (erro) {
    await rm(destinoSnapshot, { force: true });
    await rm(destinoManifesto, { force: true });
    throw erro;
  } finally {
    await rm(temporarioManifesto, { force: true });
  }
}

async function aplicarRetencao(diretorio, classe) {
  const snapshots = await listarSnapshots(diretorio, classe);
  for (const snapshot of snapshots.slice(RETENCAO[classe])) {
    await rm(snapshot.caminho, { force: true });
    await rm(caminhoManifesto(snapshot.caminho), { force: true });
  }
}

async function executarBackup() {
  const [origem, raiz] = await Promise.all([prepararOrigem(), prepararRaizBackup()]);
  const externa = await configurarCopiaExterna(raiz);
  const liberarLock = await adquirirLock(raiz);
  let temporario;

  try {
    const diretorios = {
      daily: path.join(raiz, "daily"),
      weekly: path.join(raiz, "weekly"),
      monthly: path.join(raiz, "monthly"),
    };
    await Promise.all(
      Object.values(diretorios).map((diretorio) => mkdir(diretorio, { recursive: true, mode: 0o700 })),
    );

    const agora = new Date();
    const destino = path.join(diretorios.daily, nomeDiario(agora));
    temporario = path.join(diretorios.daily, `.${randomUUID()}.sqlite3.tmp`);
    const destinoSql = `'${temporario.replaceAll("'", "''")}'`;
    await sqliteSomenteLeitura(origem, `VACUUM INTO ${destinoSql};`);
    await chmod(temporario, 0o600);
    await validarSnapshot(temporario);

    const informacoes = await stat(temporario);
    if (informacoes.size === 0) throw new Error("O snapshot SQLite gerado está vazio.");
    const hash = await sha256(temporario);
    await rename(temporario, destino);
    temporario = undefined;
    await chmod(destino, 0o600);

    const manifesto = {
      version: 1,
      created_at: agora.toISOString(),
      database: { path: origem },
      snapshot: {
        class: "daily",
        path: destino,
        size: informacoes.size,
        sha256: hash,
        mode: "0600",
        integrity_check: "ok",
      },
      promotions: [],
      external: {
        configured: externa.configured,
        success: externa.configured ? false : null,
        error: null,
        path: null,
        manifest_path: null,
      },
    };
    await escreverManifesto(manifesto);

    manifesto.promotions = [
      await promover("weekly", semanaIso(agora), destino, manifesto, diretorios.weekly),
      await promover("monthly", agora.toISOString().slice(0, 7), destino, manifesto, diretorios.monthly),
    ];
    await escreverManifesto(manifesto);

    if (externa.configured) {
      try {
        const copia = await copiarExternamente(destino, manifesto, externa);
        manifesto.external = {
          configured: true,
          success: true,
          error: null,
          path: copia.path,
          size: copia.size,
          manifest_path: copia.manifest_path,
          manifest_size: copia.manifest_size,
        };
      } catch (erro) {
        manifesto.external = {
          configured: true,
          success: false,
          error: mensagemErro(erro),
          path: null,
          manifest_path: null,
        };
        await escreverManifesto(manifesto);
        throw erro;
      }
    }
    await escreverManifesto(manifesto);

    for (const classe of Object.keys(RETENCAO)) {
      await aplicarRetencao(diretorios[classe], classe);
    }

    console.log(JSON.stringify({ snapshot: destino, manifest: caminhoManifesto(destino), ...manifesto.external }));
  } finally {
    if (temporario) await rm(temporario, { force: true });
    await liberarLock();
  }
}

const executadoDiretamente =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (executadoDiretamente) {
  let alerta;
  try {
    alerta = configurarAlerta();
    await executarBackup();
  } catch (erro) {
    console.error(`Backup SQLite falhou: ${mensagemErro(erro)}`);
    await enviarAlerta(alerta, erro);
    process.exitCode = 1;
  }
}
