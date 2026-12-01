import { z } from "zod";

export const esquemaUploadDocumento = z.object({
  id_lead: z.string().min(1, "Lead invalido.").describe("UUID do lead que receberá o documento."),
  nome_arquivo: z.string().trim().min(1).max(255).regex(/\.pdf$/i).refine(
    (nome) => !/[\\/]/.test(nome) && !nome.includes("://"),
    "Informe somente o nome do arquivo PDF.",
  ).describe("Nome do arquivo PDF, sem caminho."),
  mime_type: z.literal("application/pdf").describe("Tipo MIME obrigatório do documento."),
  conteudo_base64: z.string().min(1).max(15_000_000, "Documento excede o limite de 10MB.").describe("Conteúdo do PDF codificado em base64, até 10MB."),
}).strict();

export type EntradaUploadDocumento = z.input<typeof esquemaUploadDocumento>;
