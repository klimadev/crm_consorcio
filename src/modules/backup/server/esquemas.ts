import { z } from "zod";

export const esquemaExportacaoBackup = z.object({}).strict();
export type EntradaExportacaoBackup = z.input<typeof esquemaExportacaoBackup>;
