import { randomBytes } from "node:crypto";
import { readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import {
  limparBackupsTemporariosExpirados,
  PASTA_BACKUP_TEMPORARIA,
  TTL_BACKUP_TEMPORARIO_MS,
} from "@/lib/backup-sqlite";
import type { ContextoOperacao } from "@/lib/dominio";

const MIME_SQLITE = "application/x-sqlite3";

type RegistroRecurso = {
  caminho: string;
  idEmpresa: string;
  idTitular: string;
  idChaveApi: string | null;
  expiraEm: number;
  timer: NodeJS.Timeout;
};

export type RecursoTemporarioMcp = {
  uri: string;
  tamanho: number;
  expira_em: string;
  mime_type: typeof MIME_SQLITE;
};

export class RecursosTemporariosMcp {
  private readonly registros = new Map<string, RegistroRecurso>();
  private readonly limpezaInicial: Promise<void>;

  constructor(private readonly diretorio = PASTA_BACKUP_TEMPORARIA) {
    this.limpezaInicial = limparBackupsTemporariosExpirados(diretorio);
  }

  async registrar(contexto: ContextoOperacao, caminho: string): Promise<RecursoTemporarioMcp> {
    await Promise.all([
      this.limpezaInicial,
      limparBackupsTemporariosExpirados(path.dirname(caminho)),
    ]);
    const informacoes = await stat(caminho);
    const token = randomBytes(32).toString("base64url");
    const uri = `crm://backup/${token}`;
    const expiraEm = Date.now() + TTL_BACKUP_TEMPORARIO_MS;
    const timer = setTimeout(() => {
      void this.expirar(uri);
    }, TTL_BACKUP_TEMPORARIO_MS);
    timer.unref();

    this.registros.set(uri, {
      caminho,
      idEmpresa: contexto.id_empresa,
      idTitular: contexto.id_titular,
      idChaveApi: contexto.id_chave_api,
      expiraEm,
      timer,
    });

    return {
      uri,
      tamanho: informacoes.size,
      expira_em: new Date(expiraEm).toISOString(),
      mime_type: MIME_SQLITE,
    };
  }

  async ler(
    contexto: ContextoOperacao,
    uri: string,
  ): Promise<{ conteudo: Buffer; mime_type: typeof MIME_SQLITE } | null> {
    const caminho = this.registros.get(uri)?.caminho;
    await Promise.all([
      this.limpezaInicial,
      limparBackupsTemporariosExpirados(caminho ? path.dirname(caminho) : this.diretorio),
    ]);
    const registro = this.registros.get(uri);
    if (!registro) return null;

    if (
      registro.idEmpresa !== contexto.id_empresa ||
      registro.idTitular !== contexto.id_titular ||
      registro.idChaveApi !== contexto.id_chave_api
    ) {
      return null;
    }

    if (Date.now() >= registro.expiraEm) {
      await this.expirar(uri);
      return null;
    }

    // Consumo síncrono no Map impede duas leituras concorrentes do mesmo recurso.
    this.registros.delete(uri);
    clearTimeout(registro.timer);
    try {
      const conteudo = await readFile(registro.caminho);
      return { conteudo, mime_type: MIME_SQLITE };
    } catch {
      return null;
    } finally {
      await rm(registro.caminho, { force: true }).catch(() => undefined);
    }
  }

  private async expirar(uri: string): Promise<void> {
    const registro = this.registros.get(uri);
    if (!registro) return;
    this.registros.delete(uri);
    clearTimeout(registro.timer);
    await rm(registro.caminho, { force: true }).catch(() => undefined);
  }
}

const recursosTemporarios = new RecursosTemporariosMcp();

export function registrarRecursoTemporarioMcp(
  contexto: ContextoOperacao,
  caminho: string,
): Promise<RecursoTemporarioMcp> {
  return recursosTemporarios.registrar(contexto, caminho);
}

export function lerRecursoTemporarioMcp(
  contexto: ContextoOperacao,
  uri: string,
): Promise<{ conteudo: Buffer; mime_type: typeof MIME_SQLITE } | null> {
  return recursosTemporarios.ler(contexto, uri);
}
