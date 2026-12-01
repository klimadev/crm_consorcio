import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import { esquemaUploadDocumento } from "@/modules/documentos/server/esquemas";
import { executarUploadDocumento } from "@/modules/documentos/server/upload-documento";

type HandlerDocumentos = (
  contexto: ContextoOperacao,
  args: unknown,
) => Promise<ResultadoOperacao<unknown>>;

export const schemasDocumentos = {
  crm_document_upload: esquemaUploadDocumento,
} as const;

export const handlersDocumentos = {
  crm_document_upload: (contexto, args) => executarUploadDocumento(contexto, args),
} satisfies Record<keyof typeof schemasDocumentos, HandlerDocumentos>;
