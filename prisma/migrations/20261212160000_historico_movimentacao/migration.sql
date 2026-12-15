-- CreateTable
CREATE TABLE "HistoricoMovimentacao" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "id_empresa" TEXT NOT NULL,
    "id_lead" TEXT,
    "id_parcela" TEXT,
    "tipo" TEXT NOT NULL,
    "de" TEXT,
    "para" TEXT,
    "id_usuario" TEXT,
    "nome_usuario" TEXT,
    "origem" TEXT NOT NULL DEFAULT 'WEB',
    "detalhe" TEXT,
    "criado_em" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "HistoricoMovimentacao_id_empresa_fkey" FOREIGN KEY ("id_empresa") REFERENCES "Empresa"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HistoricoMovimentacao_id_lead_fkey" FOREIGN KEY ("id_lead") REFERENCES "Lead"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HistoricoMovimentacao_id_parcela_fkey" FOREIGN KEY ("id_parcela") REFERENCES "Parcela"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "HistoricoMovimentacao_id_empresa_criado_em_idx" ON "HistoricoMovimentacao"("id_empresa", "criado_em");

-- CreateIndex
CREATE INDEX "HistoricoMovimentacao_id_lead_criado_em_idx" ON "HistoricoMovimentacao"("id_lead", "criado_em");

-- CreateIndex
CREATE INDEX "HistoricoMovimentacao_id_parcela_criado_em_idx" ON "HistoricoMovimentacao"("id_parcela", "criado_em");

-- CreateIndex
CREATE INDEX "HistoricoMovimentacao_id_empresa_tipo_criado_em_idx" ON "HistoricoMovimentacao"("id_empresa", "tipo", "criado_em");
