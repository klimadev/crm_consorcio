import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { sessaoDoContexto } from "@/lib/contexto-operacao";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import { whereLeadsPorPerfil } from "@/lib/permissoes";
import { prisma } from "@/lib/prisma";
import { esquemaUploadDocumento } from "./esquemas";

export { esquemaUploadDocumento } from "./esquemas";
export type { EntradaUploadDocumento } from "./esquemas";
export type SaidaUploadDocumento = {
  id_lead: string;
  url: string;
  nome: string;
  tamanho: number;
};

const TAMANHO_MAXIMO_PDF = 10 * 1024 * 1024;
const ASSINATURA_PDF = Buffer.from("%PDF-");
const BASE64_CANONICO = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function decodificarPdf(conteudo: string): Buffer | null {
  if (
    conteudo.length % 4 !== 0 ||
    conteudo.length > 4 * Math.ceil(TAMANHO_MAXIMO_PDF / 3) ||
    !BASE64_CANONICO.test(conteudo)
  ) {
    return null;
  }

  const buffer = Buffer.from(conteudo, "base64");
  if (buffer.length > TAMANHO_MAXIMO_PDF || !buffer.subarray(0, 5).equals(ASSINATURA_PDF)) {
    return null;
  }

  return buffer;
}

export async function executarUploadDocumento(
  contexto: ContextoOperacao,
  entrada: unknown,
  opcoes: { diretorioUploads?: string } = {},
): Promise<ResultadoOperacao<SaidaUploadDocumento>> {
  const validacao = esquemaUploadDocumento.safeParse(entrada);
  if (!validacao.success) {
    return { ok: false, codigo: "VALIDACAO", erro: "Documento PDF inválido." };
  }

  const buffer = decodificarPdf(validacao.data.conteudo_base64);
  if (!buffer) {
    return { ok: false, codigo: "VALIDACAO", erro: "PDF base64 inválido ou maior que 10 MB." };
  }

  let lead: { id: string } | null;
  try {
    const escopo = await whereLeadsPorPerfil(sessaoDoContexto(contexto));
    lead = await prisma.lead.findFirst({
      where: { ...escopo, id: validacao.data.id_lead },
      select: { id: true },
    });
  } catch {
    return { ok: false, codigo: "ERRO_INTERNO", erro: "Não foi possível validar o lead." };
  }
  if (!lead) {
    return { ok: false, codigo: "NAO_ENCONTRADO", erro: "Lead não encontrado." };
  }

  const diretorio = opcoes.diretorioUploads ?? path.join(process.cwd(), "public", "uploads");
  const nomeGravado = `${randomUUID()}.pdf`;
  const caminho = path.join(diretorio, nomeGravado);
  const url = `/uploads/${nomeGravado}`;

  try {
    if (!contexto.dry_run) {
      await mkdir(diretorio, { recursive: true, mode: 0o700 });
      await writeFile(caminho, buffer, { flag: "wx", mode: 0o600 });
    }
    await prisma.lead.update({
      where: { id: lead.id },
      data: { documento_aprovacao_url: url },
    });
  } catch {
    if (!contexto.dry_run) await rm(caminho, { force: true }).catch(() => undefined);
    return { ok: false, codigo: "ERRO_INTERNO", erro: "Não foi possível gravar o documento." };
  }

  return {
    ok: true,
    dados: {
      id_lead: lead.id,
      url,
      nome: validacao.data.nome_arquivo,
      tamanho: buffer.length,
    },
  };
}
