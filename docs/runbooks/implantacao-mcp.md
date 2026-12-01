# Implantação e rollback do MCP

## Regras invariantes

- MCP começa com `MCP_ENABLED=false`, `MCP_TOOLS_ENABLED` vazio e `MCP_MODE=shadow`.
- Agentes auxiliares não executam migração, deploy, restart ou escrita em produção.
- Testes de escrita e restore usam somente bancos isolados. Produção recebe apenas health checks e smoke read-only.
- Nenhuma mudança de contratação de schema é feita na primeira versão: somente tabelas, colunas e índices aditivos.
- WhatsApp/Evolution não faz parte da superfície MCP.

## Decisão operacional de 2026-11-26

O backup local diário e o hardening da cópia externa estão concluídos. O usuário aceitou manter banco e backups no mesmo disco e assumir o risco de perda do servidor inteiro. Migrações podem ser liberadas com snapshot local recente, integridade e restauração testada; storage externo/GPG é opcional.

## Gates antes de código com schema

1. Build e testes passando em `/var/www/crmconsorcio-staging`, com banco, uploads, `.next`, serviço e segredos próprios.
2. Snapshot consistente criado por `scripts/backup-sqlite.mjs` e manifesto válido.
3. Restore da mesma base executado com sucesso em staging, aplicação iniciada contra a cópia e smoke read-only concluído. Cópia externa é opcional; quando configurada, também deve ser validada.
4. Migração ensaiada na cópia e revisão independente concluída.

## Sequência de migração em produção

Somente após aprovação explícita e registro da versão:

```bash
cd /var/www/crmconsorcio
CRM_DATABASE_PATH=/var/www/crmconsorcio/prisma/dev.db \
CRM_BACKUP_ROOT=/var/backups/crmconsorcio \
  node scripts/backup-sqlite.mjs
```

Confirme o novo manifesto e o restore. Se a cópia externa opcional estiver configurada, confirme-a também. Depois:

```bash
pnpm prisma migrate deploy
pnpm exec prisma generate
pnpm build && systemctl restart crmconsorcio
journalctl -u crmconsorcio -n 100 --no-pager
```

Execute somente smoke read-only. Registre release, horário, snapshot, migração, checks e modo MCP. Qualquer falha interrompe o rollout; não execute comandos destrutivos automáticos.

## Ativação progressiva

Cada transição exige evidência da fase anterior:

1. `shadow`: initialize/listagens, sem chamada de domínio.
2. `read`: somente tools `read`.
3. `approved_write`: toda mutação exige aprovação.
4. `full_write`: somente `write` pode ser autônoma; `sensitive`, `destructive` e `financial_write` continuam exigindo aprovação.

A allowlist começa vazia e recebe tools por capability. Revogação de key e desligamento do MCP devem valer na requisição seguinte.

## Evidências da implantação de 2026-11-27

- Gates: `pnpm run lint:fast` sem erros; 432 testes Vitest aprovados e 10 integrações WhatsApp ignoradas; 35 testes Node de backup/staging/seed/A-B aprovados.
- Build limpo de staging concluído; build final após a exceção HTTPS concluído em 137s, com restart imediato. Não reativar o cache incremental após builds interrompidos: preservar `.next` fora do projeto e reconstruir do zero.
- `tests/mcp-acceptance.mjs` passou em staging com dois tenants: initialize, prompts/resources, 54 tools allowlistadas, ausência de WhatsApp, dry-run sem efeito, aprovação, replay idempotente, isolamento e revogação 401. Contratos 403/429 foram verificados nos testes de protocolo.
- Browser validou catálogo, foco/teclado, dialog de API key, dry-run `SUCESSO`, execução real separada e viewport 390px sem overflow horizontal.
- Snapshot A: `/var/backups/crmconsorcio/daily/crm-2026-11-27T16-01-54-029Z-c96948c3-4ce9-46df-9b23-d825b00d8217.sqlite3`. O ensaio A/B migrou somente B, validou `dry_run` e `Agente.autonomia` e manteve o SHA-256 de A em `a6b4a48c4b9aa140a2f77c4855438fdd7be644c90e9fd5f5dbddcc9f31501e6f`.
- Migração `20261127030000_mcp_persistencia` aplicada em produção em janela curta para evitar lock do SQLite. Integridade posterior `ok` e quatro tabelas principais presentes.
- Rollout `shadow` → `read` (18 tools) → `approved_write` (54 tools) → `full_write` executado somente com smoke read-only. Em todos os estágios, Bearer inválido retornou 401 após o processo ficar pronto; login público final 200, API sem sessão 401 e logs sem erros.
- O Apache do domínio real passou a enviar `X-Forwarded-Proto=https`; `apache2ctl configtest` retornou `Syntax OK`. Produção termina em `MCP_MODE=full_write`, mantendo aprovação obrigatória para `sensitive`, `destructive` e `financial_write`.

## Rollback

Em regressão:

1. Defina `MCP_ENABLED=false` e esvazie `MCP_TOOLS_ENABLED` quando necessário.
2. Restaure a release anterior da aplicação e reinicie pelo systemd.
3. Mantenha o schema aditivo; não faça drop/rename como rollback.
4. Preserve auditoria e registre versão, motivo e smoke.

Rollback de aplicação não implica restauração do banco. Restore integral de produção exige aprovação explícita, janela controlada e análise das escritas posteriores ao snapshot; nunca é automático.

## Falhas operacionais

Falha de backup, integridade ou espaço em disco bloqueia migrações até nova evidência válida. Falha da cópia externa bloqueia somente quando esse recurso opcional estiver configurado. Alertas são enviados pela configuração documentada em `docs/runbooks/backup-restauracao.md`.
