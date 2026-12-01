import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { gerarArquivoBackupDoTenant } from "./backup-sqlite";

let diretorio: string;
let origem: string;
let databaseUrlAnterior: string | undefined;

beforeEach(async () => {
  diretorio = await mkdtemp(path.join(tmpdir(), "crm-backup-sanitize-"));
  origem = path.join(diretorio, "origem.sqlite");
  databaseUrlAnterior = process.env.DATABASE_URL;
  process.env.DATABASE_URL = `file:${origem}`;
});

afterEach(async () => {
  if (databaseUrlAnterior === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = databaseUrlAnterior;
  await rm(diretorio, { recursive: true, force: true });
});

describe("backup SQLite sanitizado do tenant", () => {
  it("remove outros tenants, WhatsApp, anexos e segredos antes do VACUUM", async () => {
    const banco = new DatabaseSync(origem);
    banco.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE Empresa (id TEXT PRIMARY KEY, nome TEXT, senha_hash TEXT NOT NULL);
      CREATE TABLE Pdv (id TEXT PRIMARY KEY, id_empresa TEXT, id_whatsapp_instancia TEXT);
      CREATE TABLE Lead (id TEXT PRIMARY KEY, id_empresa TEXT, nome TEXT, documento_aprovacao_url TEXT);
      CREATE TABLE Pendencia (id TEXT PRIMARY KEY, id_empresa TEXT, id_lead TEXT, documento_url TEXT);
      CREATE TABLE TransferenciaLead (id TEXT PRIMARY KEY, id_lead TEXT REFERENCES Lead(id));
      CREATE TABLE WhatsappInstancia (id TEXT PRIMARY KEY, id_empresa TEXT, instance_name TEXT);
      CREATE TABLE WhatsappMensagem (id TEXT PRIMARY KEY, id_empresa TEXT, payload_json TEXT);
      CREATE TABLE LeadAnexo (id TEXT PRIMARY KEY, id_empresa TEXT, conteudo_base64 TEXT);
      CREATE TABLE LaboratorioAiConfig (id TEXT PRIMARY KEY, id_empresa TEXT, api_key TEXT);
      CREATE TABLE ChaveApi (id TEXT PRIMARY KEY, id_empresa TEXT, hash_segredo TEXT NOT NULL);
      CREATE TABLE RateLimitMcp (id TEXT PRIMARY KEY, id_chave_api TEXT, quantidade INTEGER);
      CREATE TABLE IdempotenciaMcp (id TEXT PRIMARY KEY, id_empresa TEXT, resultado_json TEXT);
      INSERT INTO Empresa VALUES ('empresa-1', 'Uma', 'segredo-empresa'), ('empresa-2', 'Outra', 'outro-segredo');
      INSERT INTO Pdv VALUES ('pdv-1', 'empresa-1', 'instancia-1'), ('pdv-2', 'empresa-2', 'instancia-2');
      INSERT INTO Lead VALUES ('lead-1', 'empresa-1', 'Lead um', '/uploads/anexo.pdf'), ('lead-2', 'empresa-2', 'Lead dois', 'segredo.pdf');
      INSERT INTO Pendencia VALUES ('pendencia-1', 'empresa-1', 'lead-1', '/uploads/outro.pdf');
      INSERT INTO TransferenciaLead VALUES ('transferencia-1', 'lead-1'), ('transferencia-2', 'lead-2');
      INSERT INTO WhatsappInstancia VALUES ('instancia-1', 'empresa-1', 'evolution-secret'), ('instancia-2', 'empresa-2', 'outra');
      INSERT INTO WhatsappMensagem VALUES ('mensagem-1', 'empresa-1', 'midia-base64-secreta');
      INSERT INTO LeadAnexo VALUES ('anexo-1', 'empresa-1', 'conteudo-secreto');
      INSERT INTO LaboratorioAiConfig VALUES ('config-1', 'empresa-1', 'api-key-secreta');
      CREATE UNIQUE INDEX ChaveApi_hash_segredo_key ON ChaveApi(hash_segredo);
      INSERT INTO ChaveApi VALUES ('chave-1', 'empresa-1', 'hash-secreto'), ('chave-2', 'empresa-2', 'outro-hash'), ('chave-3', 'empresa-1', 'segundo-hash');
      INSERT INTO RateLimitMcp VALUES ('rate-1', 'chave-1', 1), ('rate-2', 'chave-2', 2);
      INSERT INTO IdempotenciaMcp VALUES (
        'idempotencia-1',
        'empresa-1',
        '{"lead":{"id":"lead-1","nome":"Lead um","documento_aprovacao_url":"/uploads/aprovacao.pdf"},"historico":[{"status":"APROVADO","documento_url":"/uploads/documento.pdf"}]}'
      );
    `);
    banco.close();

    const arquivo = await gerarArquivoBackupDoTenant("empresa-1", { diretorio });
    const copia = new DatabaseSync(arquivo, { readOnly: true });
    try {
      const tabelas = copia.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as Array<{ name: string }>;
      expect(tabelas.map(({ name }) => name)).not.toEqual(expect.arrayContaining([
        "WhatsappInstancia",
        "WhatsappMensagem",
        "LeadAnexo",
      ]));
      expect(copia.prepare("SELECT id, senha_hash FROM Empresa").all()).toEqual([
        { id: "empresa-1", senha_hash: "removido:1" },
      ]);
      expect(copia.prepare("SELECT id, documento_aprovacao_url FROM Lead").all()).toEqual([
        { id: "lead-1", documento_aprovacao_url: null },
      ]);
      expect(copia.prepare("SELECT documento_url FROM Pendencia").all()).toEqual([
        { documento_url: null },
      ]);
      const idempotencia = copia.prepare("SELECT resultado_json FROM IdempotenciaMcp").get() as { resultado_json: string };
      expect(JSON.parse(idempotencia.resultado_json)).toEqual({
        lead: { id: "lead-1", nome: "Lead um", documento_aprovacao_url: null },
        historico: [{ status: "APROVADO", documento_url: null }],
      });
      expect(copia.prepare("SELECT id_whatsapp_instancia FROM Pdv").all()).toEqual([
        { id_whatsapp_instancia: null },
      ]);
      expect(copia.prepare("SELECT api_key FROM LaboratorioAiConfig").all()).toEqual([
        { api_key: null },
      ]);
      expect(copia.prepare("SELECT id FROM TransferenciaLead").all()).toEqual([
        { id: "transferencia-1" },
      ]);
      expect(copia.prepare("SELECT id, hash_segredo FROM ChaveApi").all()).toEqual(
        expect.arrayContaining([
          { id: "chave-1", hash_segredo: "removido:1" },
          { id: "chave-3", hash_segredo: "removido:3" },
        ]),
      );
      expect(copia.prepare("SELECT id FROM ChaveApi").all()).toHaveLength(2);
      expect(copia.prepare("SELECT id FROM RateLimitMcp").all()).toEqual([{ id: "rate-1" }]);
      expect(copia.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
      expect(copia.prepare("PRAGMA freelist_count").get()).toMatchObject({ freelist_count: 0 });
    } finally {
      copia.close();
    }
  });
});
