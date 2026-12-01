import { randomUUID } from "node:crypto";
import { chmod, mkdir, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export const PASTA_BACKUP_TEMPORARIA = path.join(tmpdir(), "backup-crm");
export const TTL_BACKUP_TEMPORARIO_MS = 15 * 60 * 1000;
const PADRAO_BACKUP_TEMPORARIO = /^backup-crm-[0-9a-f-]{36}\.sqlite$/i;

export async function limparBackupsTemporariosExpirados(diretorio: string): Promise<void> {
  let entradas;
  try {
    entradas = await readdir(diretorio, { withFileTypes: true });
  } catch {
    return;
  }

  const agora = Date.now();
  await Promise.all(entradas.map(async (entrada) => {
    if (!entrada.isFile() || !PADRAO_BACKUP_TEMPORARIO.test(entrada.name)) return;
    const caminho = path.join(diretorio, entrada.name);
    try {
      const informacoes = await stat(caminho);
      if (agora - informacoes.mtimeMs >= TTL_BACKUP_TEMPORARIO_MS) {
        await rm(caminho, { force: true });
      }
    } catch {
      // O arquivo pode ter sido consumido ou removido por outra operação.
    }
  }));
}

const TABELAS_IGNORADAS = new Set(["_prisma_migrations", "sqlite_sequence"]);
const TABELA_PROIBIDA = /whatsapp|evolution|anexo|attachment|midia|media/i;
const COLUNA_PROIBIDA = /whatsapp|evolution/i;
const COLUNA_ANEXO = /(?:anexo|arquivo|attachment|midia|media|documento).*(?:url|uri|path|caminho|base64|conteudo)|(?:url|uri|path|caminho|base64|conteudo).*(?:anexo|arquivo|attachment|midia|media|documento)/i;
const COLUNA_SEGREDO = /(?:senha|segredo|secret|token|api_?key|pepper|credential|hash)/i;
const COLUNA_JSON = /_json$/i;
const TABELA_DONA_POR_COLUNA: Record<string, string> = {
  id_chave_api: "ChaveApi",
  id_agente: "Agente",
  id_agente_versao: "AgenteVersao",
  id_lead: "Lead",
  id_pdv: "Pdv",
  id_funcionario: "Funcionario",
  id_estagio: "EstagioFunil",
};

type ColunaSqlite = { name: string; notnull: number };

function identificador(nome: string): string {
  return `"${nome.replaceAll('"', '""')}"`;
}

function redigirJson(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(redigirJson);
  if (valor === null || typeof valor !== "object") return valor;

  return Object.fromEntries(Object.entries(valor).map(([chave, conteudo]) => [
    chave,
    COLUNA_PROIBIDA.test(chave) || COLUNA_ANEXO.test(chave) || COLUNA_SEGREDO.test(chave)
      ? null
      : redigirJson(conteudo),
  ]));
}

function resolverCaminhoBanco(): string {
  const url = process.env.DATABASE_URL ?? "";
  if (!url.startsWith("file:")) {
    throw new Error("Backup SQLite indisponível: o banco configurado não é um arquivo SQLite.");
  }

  const caminhoBruto = url.slice("file:".length).split("?")[0];
  if (path.isAbsolute(caminhoBruto)) {
    return caminhoBruto;
  }

  // Prisma resolve caminhos relativos a partir da pasta do schema (prisma/)
  return path.join(process.cwd(), "prisma", caminhoBruto);
}

async function removerDadosDeOutrosTenants(caminhoCopia: string, idEmpresa: string) {
  const banco = new DatabaseSync(caminhoCopia);

  try {
    banco.exec("PRAGMA foreign_keys = OFF");
    const tabelas = banco
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all() as { name: string }[];
    const nomesTabelas = new Set(tabelas.map(({ name }) => name));
    const colunasPorTabela = new Map<string, ColunaSqlite[]>();

    for (const { name } of tabelas) {
      colunasPorTabela.set(
        name,
        banco.prepare(`PRAGMA table_info(${identificador(name)})`).all() as ColunaSqlite[],
      );
    }

    banco.exec("BEGIN IMMEDIATE");
    try {
      for (const { name } of tabelas) {
        if (TABELAS_IGNORADAS.has(name) || TABELA_PROIBIDA.test(name)) continue;

        if (name === "Empresa") {
          banco.prepare('DELETE FROM "Empresa" WHERE id <> ?').run(idEmpresa);
          continue;
        }

        if (colunasPorTabela.get(name)?.some((coluna) => coluna.name === "id_empresa")) {
          banco
            .prepare(`DELETE FROM ${identificador(name)} WHERE id_empresa IS NULL OR id_empresa <> ?`)
            .run(idEmpresa);
        }
      }

      for (const { name } of tabelas) {
        if (TABELAS_IGNORADAS.has(name) || TABELA_PROIBIDA.test(name)) continue;

        for (const coluna of colunasPorTabela.get(name) ?? []) {
          if (COLUNA_JSON.test(coluna.name)) {
            const colunaSql = identificador(coluna.name);
            const linhas = banco.prepare(
              `SELECT rowid AS id_linha, ${colunaSql} AS valor FROM ${identificador(name)} WHERE ${colunaSql} IS NOT NULL`,
            ).all() as Array<{ id_linha: number; valor: string }>;
            const atualizar = banco.prepare(
              `UPDATE ${identificador(name)} SET ${colunaSql} = ? WHERE rowid = ?`,
            );

            for (const linha of linhas) {
              let valor: unknown;
              try {
                valor = JSON.parse(linha.valor);
              } catch {
                continue;
              }
              const json = JSON.stringify(redigirJson(valor));
              if (json !== linha.valor) atualizar.run(json, linha.id_linha);
            }
            continue;
          }

          const proibida = COLUNA_PROIBIDA.test(coluna.name);
          if (!proibida && !COLUNA_ANEXO.test(coluna.name) && !COLUNA_SEGREDO.test(coluna.name)) {
            continue;
          }

          if (proibida && coluna.notnull) {
            banco.prepare(`DELETE FROM ${identificador(name)} WHERE ${identificador(coluna.name)} IS NOT NULL`).run();
            continue;
          }

          banco
            .prepare(
              `UPDATE ${identificador(name)} SET ${identificador(coluna.name)} = ${coluna.notnull ? "'removido:' || rowid" : "NULL"}`,
            )
            .run();
        }
      }

      for (const { name } of tabelas) {
        if (TABELA_PROIBIDA.test(name)) {
          banco.exec(`DROP TABLE ${identificador(name)}`);
          nomesTabelas.delete(name);
        }
      }

      let removeuOrfaos = true;
      while (removeuOrfaos) {
        removeuOrfaos = false;
        for (const nome of nomesTabelas) {
          if (TABELAS_IGNORADAS.has(nome)) continue;
          const relacoes = banco.prepare(`PRAGMA foreign_key_list(${identificador(nome)})`).all() as Array<{
            table: string;
            from: string;
            to: string | null;
          }>;

          for (const relacao of relacoes) {
            if (!nomesTabelas.has(relacao.table)) continue;
            const resultado = banco.prepare(
              `DELETE FROM ${identificador(nome)} AS filho
               WHERE filho.${identificador(relacao.from)} IS NOT NULL
                 AND NOT EXISTS (
                   SELECT 1 FROM ${identificador(relacao.table)} AS pai
                   WHERE pai.${identificador(relacao.to ?? "id")} = filho.${identificador(relacao.from)}
                 )`,
            ).run();
            if (Number(resultado.changes) > 0) removeuOrfaos = true;
          }

          for (const coluna of colunasPorTabela.get(nome) ?? []) {
            const tabelaPai = TABELA_DONA_POR_COLUNA[coluna.name];
            if (!tabelaPai || !nomesTabelas.has(tabelaPai)) continue;
            const resultado = banco.prepare(
              `DELETE FROM ${identificador(nome)} AS filho
               WHERE filho.${identificador(coluna.name)} IS NOT NULL
                 AND NOT EXISTS (
                   SELECT 1 FROM ${identificador(tabelaPai)} AS pai
                   WHERE pai.id = filho.${identificador(coluna.name)}
                 )`,
            ).run();
            if (Number(resultado.changes) > 0) removeuOrfaos = true;
          }
        }
      }

      banco.exec("COMMIT");
    } catch (erro) {
      banco.exec("ROLLBACK");
      throw erro;
    }

    banco.exec("PRAGMA foreign_keys = ON");
    const violacoes = banco.prepare("PRAGMA foreign_key_check").all();
    if (violacoes.length > 0) {
      throw new Error("Backup gerado com inconsistências de integridade referencial.");
    }

    banco.exec("VACUUM");
  } finally {
    banco.close();
  }
}

/**
 * Gera um snapshot SQLite isolado contendo apenas os dados da empresa informada.
 * Usa VACUUM INTO para criar cópia consistente (à prova de locks/WAL) e depois
 * remove os dados dos demais tenants na cópia, sem tocar no banco original.
 */
export async function gerarArquivoBackupDoTenant(
  idEmpresa: string,
  opcoes: { diretorio?: string } = {},
): Promise<string> {
  const caminhoOrigem = resolverCaminhoBanco();
  const pastaTemporaria = opcoes.diretorio ?? PASTA_BACKUP_TEMPORARIA;
  await mkdir(pastaTemporaria, { recursive: true, mode: 0o700 });
  await limparBackupsTemporariosExpirados(pastaTemporaria);

  const caminhoDestino = path.join(
    pastaTemporaria,
    `backup-crm-${randomUUID()}.sqlite`,
  );

  // Cópia consistente via conexão read-only: imune a locks/WAL, não toca no original
  const origem = new DatabaseSync(caminhoOrigem, { readOnly: true });
  try {
    origem.exec(`VACUUM INTO '${caminhoDestino.replaceAll("'", "''")}'`);
  } catch (erro) {
    await rm(caminhoDestino, { force: true }).catch(() => undefined);
    throw erro;
  } finally {
    origem.close();
  }

  try {
    await chmod(caminhoDestino, 0o600);
    await removerDadosDeOutrosTenants(caminhoDestino, idEmpresa);
  } catch (erro) {
    await rm(caminhoDestino, { force: true }).catch(() => undefined);
    throw erro;
  }

  return caminhoDestino;
}
