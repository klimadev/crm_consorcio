-- Persistência MCP: migração exclusivamente aditiva, sem tocar em tabelas legadas.
-- Rollback operacional: desligar MCP e restaurar a release anterior; estas tabelas
-- podem permanecer sem efeito. Remoção física é uma contração destrutiva separada,
-- somente após autorização, backup/restore e na ordem ChaveApi, AgenteVersao, Agente,
-- SolicitacaoAprovacao, IdempotenciaMcp, RateLimitMcp, AuditoriaMcp.
-- Não executar em produção sem ensaio em cópia isolada e gates do runbook.

BEGIN TRANSACTION;

CREATE TABLE "ChaveApi" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "id_empresa" TEXT NOT NULL,
  "id_titular" TEXT NOT NULL,
  "tipo_titular" TEXT NOT NULL,
  "agente_padrao_id" TEXT,
  "prefixo" TEXT NOT NULL,
  "hash_segredo" TEXT NOT NULL,
  "nome" TEXT NOT NULL,
  "estado" TEXT NOT NULL DEFAULT 'ATIVA' CHECK ("estado" IN ('ATIVA', 'REVOGADA')),
  "expira_em" DATETIME,
  "ultimo_uso_em" DATETIME,
  "revogada_em" DATETIME,
  "criado_em" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "atualizado_em" DATETIME NOT NULL,
  CONSTRAINT "ChaveApi_tipo_titular_check" CHECK ("tipo_titular" IN ('FUNCIONARIO', 'CONTA_EMPRESA')),
  CONSTRAINT "ChaveApi_id_empresa_fkey" FOREIGN KEY ("id_empresa") REFERENCES "Empresa" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ChaveApi_agente_padrao_id_fkey" FOREIGN KEY ("agente_padrao_id") REFERENCES "Agente" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "Agente" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "id_empresa" TEXT NOT NULL,
  "id_criador" TEXT NOT NULL,
  "tipo_criador" TEXT NOT NULL,
  "preset_id" TEXT,
  "nome" TEXT NOT NULL,
  "descricao" TEXT,
  "visibilidade" TEXT NOT NULL DEFAULT 'PESSOAL' CHECK ("visibilidade" IN ('PESSOAL', 'EMPRESA')),
  "instrucoes" TEXT NOT NULL,
  "modelo_recomendado" TEXT,
  "tools_json" TEXT NOT NULL,
  "autonomia" TEXT NOT NULL DEFAULT 'APROVAR',
  "modo" TEXT NOT NULL DEFAULT 'SELECAO' CHECK ("modo" IN ('AUTOMATICO', 'HANDOFF', 'SELECAO')),
  "estado" TEXT NOT NULL DEFAULT 'RASCUNHO' CHECK ("estado" IN ('RASCUNHO', 'PUBLICADO', 'INATIVO')),
  "versao_publicada_id" TEXT,
  "criado_em" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "atualizado_em" DATETIME NOT NULL,
  CONSTRAINT "Agente_tipo_criador_check" CHECK ("tipo_criador" IN ('FUNCIONARIO', 'CONTA_EMPRESA')),
  CONSTRAINT "Agente_id_empresa_fkey" FOREIGN KEY ("id_empresa") REFERENCES "Empresa" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "AgenteVersao" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "id_agente" TEXT NOT NULL,
  "numero" INTEGER NOT NULL,
  "instrucoes" TEXT NOT NULL,
  "modelo_recomendado" TEXT,
  "tools_json" TEXT NOT NULL,
  "autonomia" TEXT NOT NULL,
  "modo" TEXT NOT NULL,
  "snapshot_json" TEXT NOT NULL,
  "criado_em" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AgenteVersao_id_agente_fkey" FOREIGN KEY ("id_agente") REFERENCES "Agente" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "AuditoriaMcp" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "id_empresa" TEXT NOT NULL,
  "id_chave_api" TEXT,
  "id_titular" TEXT NOT NULL,
  "tipo_titular" TEXT NOT NULL,
  "perfil" TEXT NOT NULL,
  "id_pdv" TEXT,
  "id_agente" TEXT,
  "id_agente_versao" TEXT,
  "tool" TEXT NOT NULL,
  "versao_tool" INTEGER NOT NULL,
  "metodo" TEXT NOT NULL,
  "categoria" TEXT NOT NULL,
  "tipo_recurso" TEXT,
  "id_recurso" TEXT,
  "correlation_id" TEXT NOT NULL,
  "decisao" TEXT NOT NULL,
  "resultado" TEXT NOT NULL,
  "codigo_erro" TEXT,
  "resumo_json" TEXT,
  "dry_run" BOOLEAN NOT NULL DEFAULT 0,
  "duracao_ms" INTEGER,
  "iniciado_em" DATETIME NOT NULL,
  "finalizado_em" DATETIME,
  "criado_em" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "SolicitacaoAprovacao" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "id_empresa" TEXT NOT NULL,
  "id_chave_api" TEXT NOT NULL,
  "id_titular" TEXT NOT NULL,
  "tipo_titular" TEXT NOT NULL,
  "id_agente" TEXT NOT NULL,
  "id_agente_versao" TEXT NOT NULL,
  "tool" TEXT NOT NULL,
  "versao_tool" INTEGER NOT NULL,
  "tipo_recurso" TEXT,
  "id_recurso" TEXT,
  "chave_idempotencia" TEXT NOT NULL,
  "hash_argumentos" TEXT NOT NULL,
  "resumo_redigido" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDENTE' CHECK ("status" IN ('PENDENTE', 'APROVADA', 'REVOGADA', 'CONSUMIDA', 'EXPIRADA')),
  "correlation_id" TEXT NOT NULL,
  "expira_em" DATETIME NOT NULL,
  "decidida_em" DATETIME,
  "decidida_por_id" TEXT,
  "decidida_por_tipo" TEXT,
  "consumida_em" DATETIME,
  "criado_em" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "atualizado_em" DATETIME NOT NULL
);

CREATE TABLE "IdempotenciaMcp" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "id_empresa" TEXT NOT NULL,
  "id_chave_api" TEXT NOT NULL,
  "chave" TEXT NOT NULL,
  "hash_operacao" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PROCESSANDO' CHECK ("status" IN ('PROCESSANDO', 'CONCLUIDA')),
  "resultado_json" TEXT,
  "correlation_id" TEXT NOT NULL,
  "concluida_em" DATETIME,
  "expira_em" DATETIME NOT NULL,
  "criado_em" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "atualizado_em" DATETIME NOT NULL
);

CREATE TABLE "RateLimitMcp" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "id_chave_api" TEXT NOT NULL,
  "classe" TEXT NOT NULL CHECK ("classe" IN ('read', 'write')),
  "janela_inicio" DATETIME NOT NULL,
  "quantidade" INTEGER NOT NULL DEFAULT 0 CHECK ("quantidade" >= 0),
  "expira_em" DATETIME NOT NULL,
  "criado_em" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "atualizado_em" DATETIME NOT NULL
);

CREATE UNIQUE INDEX "ChaveApi_prefixo_key" ON "ChaveApi"("prefixo");
CREATE UNIQUE INDEX "ChaveApi_hash_segredo_key" ON "ChaveApi"("hash_segredo");
CREATE INDEX "ChaveApi_id_empresa_tipo_titular_id_titular_idx" ON "ChaveApi"("id_empresa", "tipo_titular", "id_titular");
CREATE INDEX "ChaveApi_id_empresa_estado_idx" ON "ChaveApi"("id_empresa", "estado");
CREATE INDEX "ChaveApi_agente_padrao_id_idx" ON "ChaveApi"("agente_padrao_id");
CREATE INDEX "ChaveApi_expira_em_idx" ON "ChaveApi"("expira_em");

CREATE INDEX "Agente_id_empresa_id_criador_tipo_criador_idx" ON "Agente"("id_empresa", "id_criador", "tipo_criador");
CREATE INDEX "Agente_id_empresa_visibilidade_estado_idx" ON "Agente"("id_empresa", "visibilidade", "estado");
CREATE INDEX "Agente_preset_id_idx" ON "Agente"("preset_id");
CREATE UNIQUE INDEX "AgenteVersao_id_agente_numero_key" ON "AgenteVersao"("id_agente", "numero");
CREATE INDEX "AgenteVersao_id_agente_criado_em_idx" ON "AgenteVersao"("id_agente", "criado_em");

CREATE INDEX "AuditoriaMcp_criado_em_idx" ON "AuditoriaMcp"("criado_em");
CREATE INDEX "AuditoriaMcp_id_chave_api_criado_em_idx" ON "AuditoriaMcp"("id_chave_api", "criado_em");
CREATE INDEX "AuditoriaMcp_id_empresa_id_titular_tipo_titular_criado_em_idx" ON "AuditoriaMcp"("id_empresa", "id_titular", "tipo_titular", "criado_em");
CREATE INDEX "AuditoriaMcp_id_empresa_id_agente_criado_em_idx" ON "AuditoriaMcp"("id_empresa", "id_agente", "criado_em");
CREATE INDEX "AuditoriaMcp_correlation_id_idx" ON "AuditoriaMcp"("correlation_id");
CREATE INDEX "AuditoriaMcp_id_empresa_tool_resultado_criado_em_idx" ON "AuditoriaMcp"("id_empresa", "tool", "resultado", "criado_em");

CREATE UNIQUE INDEX "SolicitacaoAprovacao_id_chave_api_chave_idempotencia_key" ON "SolicitacaoAprovacao"("id_chave_api", "chave_idempotencia");
CREATE INDEX "SolicitacaoAprovacao_expira_em_status_idx" ON "SolicitacaoAprovacao"("expira_em", "status");
CREATE INDEX "SolicitacaoAprovacao_id_empresa_id_titular_status_criado_em_idx" ON "SolicitacaoAprovacao"("id_empresa", "id_titular", "status", "criado_em");
CREATE INDEX "SolicitacaoAprovacao_criado_em_idx" ON "SolicitacaoAprovacao"("criado_em");

CREATE UNIQUE INDEX "IdempotenciaMcp_id_chave_api_chave_key" ON "IdempotenciaMcp"("id_chave_api", "chave");
CREATE INDEX "IdempotenciaMcp_expira_em_idx" ON "IdempotenciaMcp"("expira_em");
CREATE INDEX "IdempotenciaMcp_id_empresa_criado_em_idx" ON "IdempotenciaMcp"("id_empresa", "criado_em");

CREATE UNIQUE INDEX "RateLimitMcp_id_chave_api_classe_janela_inicio_key" ON "RateLimitMcp"("id_chave_api", "classe", "janela_inicio");
CREATE INDEX "RateLimitMcp_expira_em_idx" ON "RateLimitMcp"("expira_em");

-- O snapshot publicado não pode ser editado, inclusive fora dos services Prisma.
CREATE TRIGGER "AgenteVersao_snapshot_imutavel"
BEFORE UPDATE ON "AgenteVersao"
FOR EACH ROW
BEGIN
  SELECT RAISE(ABORT, 'AgenteVersao e imutavel');
END;

COMMIT;
