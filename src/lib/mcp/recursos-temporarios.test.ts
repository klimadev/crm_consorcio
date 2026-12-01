import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoOperacao } from "@/lib/dominio";
import { RecursosTemporariosMcp } from "./recursos-temporarios";

const contexto: ContextoOperacao = {
  id_usuario: "empresa-1",
  id_titular: "empresa-1",
  tipo_titular: "CONTA_EMPRESA",
  id_empresa: "empresa-1",
  perfil: "EMPRESA",
  id_pdv: null,
  id_chave_api: "chave-1",
  id_agente: "agente-1",
  origem: "MCP",
  correlation_id: "correlation-1",
  permitir_outbound_whatsapp: false,
};

let diretorio: string;
let caminho: string;

beforeEach(async () => {
  diretorio = await mkdtemp(path.join(tmpdir(), "crm-mcp-resource-"));
  caminho = path.join(diretorio, "snapshot.sqlite");
  await writeFile(caminho, "SQLite format 3\0dados");
});

afterEach(async () => {
  vi.useRealTimers();
  await rm(diretorio, { recursive: true, force: true });
});

describe("recurso MCP temporário", () => {
  it("usa URI aleatória, não expõe caminho e remove após uma única leitura", async () => {
    const recursos = new RecursosTemporariosMcp();
    const recurso = await recursos.registrar(contexto, caminho);

    expect(recurso.uri).toMatch(/^crm:\/\/backup\/[A-Za-z0-9_-]{43}$/);
    expect(recurso).toMatchObject({ tamanho: 21, mime_type: "application/x-sqlite3" });
    expect(JSON.stringify(recurso)).not.toContain(diretorio);

    const lido = await recursos.ler(contexto, recurso.uri);
    expect(lido?.conteudo.toString()).toBe("SQLite format 3\0dados");
    await expect(readFile(caminho)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(recursos.ler(contexto, recurso.uri)).resolves.toBeNull();
  });

  it("não permite outro titular e consome apenas uma leitura concorrente", async () => {
    const recursos = new RecursosTemporariosMcp();
    const recurso = await recursos.registrar(contexto, caminho);

    await expect(recursos.ler({
      ...contexto,
      id_empresa: "empresa-2",
      id_titular: "empresa-2",
    }, recurso.uri)).resolves.toBeNull();

    const leituras = await Promise.all([
      recursos.ler(contexto, recurso.uri),
      recursos.ler(contexto, recurso.uri),
    ]);
    expect(leituras.filter((leitura) => leitura !== null)).toHaveLength(1);
  });

  it("remove apenas backups expirados e invalida a URI após restart do módulo", async () => {
    caminho = path.join(diretorio, `backup-crm-${randomUUID()}.sqlite`);
    const arquivoEstranho = path.join(diretorio, "arquivo-que-nao-e-backup.sqlite");
    await writeFile(caminho, "backup temporário");
    await writeFile(arquivoEstranho, "não remover");

    const recursosAntesDoRestart = new RecursosTemporariosMcp(diretorio);
    const recurso = await recursosAntesDoRestart.registrar(contexto, caminho);
    const ha16Minutos = new Date(Date.now() - 16 * 60 * 1000);
    await utimes(caminho, ha16Minutos, ha16Minutos);
    await utimes(arquivoEstranho, ha16Minutos, ha16Minutos);

    vi.resetModules();
    // Import dinâmico proposital: este teste exercita uma nova instância do módulo após restart.
    const { RecursosTemporariosMcp: RecursosAposRestart } = await import("./recursos-temporarios");
    const recursosDepoisDoRestart = new RecursosAposRestart(diretorio);

    await expect(recursosDepoisDoRestart.ler(contexto, recurso.uri)).resolves.toBeNull();
    await expect(readFile(caminho)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(readFile(arquivoEstranho, "utf8")).resolves.toBe("não remover");
  });

  it("expira e remove o arquivo após 15 minutos", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-27T12:00:00.000Z"));
    const recursos = new RecursosTemporariosMcp();
    const recurso = await recursos.registrar(contexto, caminho);

    expect(recurso.expira_em).toBe("2026-11-27T12:15:00.000Z");
    await vi.advanceTimersByTimeAsync(15 * 60 * 1000);

    await expect(recursos.ler(contexto, recurso.uri)).resolves.toBeNull();
    vi.useRealTimers();
    await expect.poll(async () => {
      try {
        await readFile(caminho);
        return false;
      } catch {
        return true;
      }
    }).toBe(true);
  });
});
