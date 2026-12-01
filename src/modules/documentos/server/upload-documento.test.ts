import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContextoOperacao } from "@/lib/dominio";
import { whereLeadsPorPerfil } from "@/lib/permissoes";
import { prisma } from "@/lib/prisma";
import { executarUploadDocumento } from "./upload-documento";

vi.mock("@/lib/permissoes", () => ({ whereLeadsPorPerfil: vi.fn<any>() }));
vi.mock("@/lib/prisma", () => ({
  prisma: { lead: { findFirst: vi.fn<any>(), update: vi.fn<any>() } },
}));

const whereLeadsMock = vi.mocked(whereLeadsPorPerfil);
const leadMock = vi.mocked(prisma.lead);

const contexto: ContextoOperacao = {
  id_usuario: "usuario-1",
  id_titular: "usuario-1",
  tipo_titular: "FUNCIONARIO",
  id_empresa: "empresa-1",
  perfil: "COLABORADOR",
  id_pdv: "pdv-1",
  id_chave_api: "chave-1",
  id_agente: "agente-1",
  origem: "MCP",
  correlation_id: "correlation-1",
  permitir_outbound_whatsapp: false,
};

const entradaValida = {
  id_lead: "lead-1",
  nome_arquivo: "documento.pdf",
  mime_type: "application/pdf",
  conteudo_base64: Buffer.from("%PDF-1.7\nconteudo").toString("base64"),
};

describe("upload de documento", () => {
  beforeEach(() => {
    whereLeadsMock.mockResolvedValue({
      id_empresa: "empresa-1",
      id_funcionario: "usuario-1",
    } as never);
    leadMock.findFirst.mockResolvedValue(null);
  });

  it("rejeita MIME diferente antes de consultar ou gravar", async () => {
    const resultado = await executarUploadDocumento(contexto, {
      ...entradaValida,
      mime_type: "text/plain",
    });

    expect(resultado).toMatchObject({ ok: false, codigo: "VALIDACAO" });
  });

  it.each([
    ["url", "https://example.com/documento.pdf"],
    ["caminho", "/tmp/documento.pdf"],
  ])("não aceita %s no payload", async (campo, valor) => {
    const resultado = await executarUploadDocumento(contexto, {
      ...entradaValida,
      [campo]: valor,
    });

    expect(resultado).toMatchObject({ ok: false, codigo: "VALIDACAO" });
  });

  it.each(["/tmp/documento.pdf", "https://example.com/documento.pdf", "C:\\\\pasta\\\\documento.pdf"])(
    "rejeita nome de arquivo com URL ou caminho: %s",
    async (nome_arquivo) => {
      const resultado = await executarUploadDocumento(contexto, {
        ...entradaValida,
        nome_arquivo,
      });
      expect(resultado).toMatchObject({ ok: false, codigo: "VALIDACAO" });
    },
  );

  it("rejeita base64 malformado ou conteúdo que não seja PDF", async () => {
    for (const conteudo_base64 of ["not base64!", Buffer.from("texto puro").toString("base64")]) {
      const resultado = await executarUploadDocumento(contexto, {
        ...entradaValida,
        conteudo_base64,
      });
      expect(resultado).toMatchObject({ ok: false, codigo: "VALIDACAO" });
    }
  });

  it("rejeita mais de 10 MB decodificados", async () => {
    const resultado = await executarUploadDocumento(contexto, {
      ...entradaValida,
      conteudo_base64: Buffer.concat([
        Buffer.from("%PDF-"),
        Buffer.alloc(10 * 1024 * 1024),
      ]).toString("base64"),
    });

    expect(resultado).toMatchObject({ ok: false, codigo: "VALIDACAO" });
  });

  it("nega lead fora do escopo sem criar arquivo", async () => {
    const diretorio = await mkdtemp(path.join(tmpdir(), "crm-upload-scope-"));
    try {
      const resultado = await executarUploadDocumento(contexto, entradaValida, {
        diretorioUploads: diretorio,
      });

      expect(resultado).toMatchObject({ ok: false, codigo: "NAO_ENCONTRADO" });
      expect(leadMock.findFirst).toHaveBeenCalledWith({
        where: {
          id_empresa: "empresa-1",
          id_funcionario: "usuario-1",
          id: "lead-1",
        },
        select: { id: true },
      });
      expect(leadMock.update).not.toHaveBeenCalled();
      await expect(readdir(diretorio)).resolves.toEqual([]);
    } finally {
      await rm(diretorio, { recursive: true, force: true });
    }
  });

  it("dry-run valida e atualiza o domínio sem criar arquivo", async () => {
    const diretorio = await mkdtemp(path.join(tmpdir(), "crm-upload-dry-run-"));
    leadMock.findFirst.mockResolvedValue({ id: "lead-1" } as never);
    leadMock.update.mockResolvedValue({ id: "lead-1" } as never);

    try {
      const resultado = await executarUploadDocumento(
        { ...contexto, dry_run: true },
        entradaValida,
        { diretorioUploads: diretorio },
      );

      expect(resultado).toMatchObject({ ok: true, dados: { id_lead: "lead-1" } });
      expect(leadMock.update).toHaveBeenCalledOnce();
      await expect(readdir(diretorio)).resolves.toEqual([]);
    } finally {
      await rm(diretorio, { recursive: true, force: true });
    }
  });

  it("grava somente o PDF decodificado e associa a URL ao lead visível", async () => {
    const diretorio = await mkdtemp(path.join(tmpdir(), "crm-upload-success-"));
    leadMock.findFirst.mockResolvedValue({ id: "lead-1" } as never);
    leadMock.update.mockResolvedValue({ id: "lead-1" } as never);

    try {
      const resultado = await executarUploadDocumento(contexto, entradaValida, {
        diretorioUploads: diretorio,
      });

      expect(resultado).toMatchObject({
        ok: true,
        dados: {
          id_lead: "lead-1",
          nome: "documento.pdf",
          tamanho: Buffer.from(entradaValida.conteudo_base64, "base64").length,
        },
      });
      if (!resultado.ok) throw new Error("upload deveria ter sucesso");
      expect(resultado.dados.url).toMatch(/^\/uploads\/[0-9a-f-]+\.pdf$/);
      expect(resultado.dados).not.toHaveProperty("caminho");

      const [nomeGravado] = await readdir(diretorio);
      await expect(readFile(path.join(diretorio, nomeGravado), "utf8")).resolves.toBe(
        "%PDF-1.7\nconteudo",
      );
      expect(leadMock.update).toHaveBeenCalledWith({
        where: { id: "lead-1" },
        data: { documento_aprovacao_url: resultado.dados.url },
      });
    } finally {
      await rm(diretorio, { recursive: true, force: true });
    }
  });
});
