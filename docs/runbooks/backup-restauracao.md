# Backup e restauração do SQLite

## Política

O snapshot usa `VACUUM INTO` por uma conexão SQLite `file:...?mode=ro`, portanto inclui o conteúdo confirmado no WAL sem copiar diretamente o banco em uso. A origem e a restauração precisam conter as tabelas `Empresa`, `Lead` e `_prisma_migrations`; um SQLite vazio ou de outra aplicação é rejeitado. Cada arquivo passa por `PRAGMA integrity_check`, recebe permissão `0600`, SHA-256 e manifesto JSON antes de entrar na retenção.

- `daily`: 14 snapshots;
- `weekly`: 8 snapshots, um por semana ISO;
- `monthly`: 12 snapshots, um por mês UTC;
- promoções semanal e mensal copiam e validam o diário, sem apagar a origem;
- retenção só executa depois do snapshot, das promoções e da cópia externa configurada terminarem com sucesso;
- um lock no diretório de backup impede execuções concorrentes.

Nenhum script lê `.env` nem usa `DATABASE_URL`. O banco é selecionado exclusivamente por `CRM_DATABASE_PATH`.

## Backup manual

Execute a partir do webroot. Os dois caminhos são obrigatórios e absolutos; a raiz de backup precisa estar fora do webroot:

```bash
cd /var/www/crmconsorcio
CRM_DATABASE_PATH=/var/www/crmconsorcio/prisma/dev.db \
CRM_BACKUP_ROOT=/var/backups/crmconsorcio \
  node scripts/backup-sqlite.mjs
```

A saída JSON informa `snapshot` e `manifest`. O layout é:

```text
/var/backups/crmconsorcio/
├── daily/
├── weekly/
└── monthly/
```

Uma falha retorna código diferente de zero. Não use um snapshot sem manifesto válido como proteção para migração.

## Cópia externa criptografada

A cópia externa é opcional, mas a configuração parcial é erro. Defina **as três** variáveis:

```bash
CRM_BACKUP_EXTERNAL_DIR=/mnt/storage-externo/crmconsorcio \
CRM_BACKUP_GPG_RECIPIENT=backup@example.invalid \
GNUPGHOME=/var/lib/crmconsorcio/gnupg
```

`CRM_BACKUP_EXTERNAL_DIR` e `GNUPGHOME` precisam ser caminhos absolutos de diretórios **já existentes**; o script não os cria. O destino deve ficar fora do webroot, separado de `CRM_BACKUP_ROOT` e em dispositivo/mount diferente de ambos. A comparação de `stat.dev` rejeita outra pasta no mesmo disco.

Provisione o keyring público com o mesmo usuário do unit, sem private keys no servidor de backup:

```bash
install -d -m 0700 /var/lib/crmconsorcio/gnupg
gpg --homedir /var/lib/crmconsorcio/gnupg --import chave-publica-backup.asc
```

O GPG recebe `--homedir` explícito. São enviados dois arquivos criptografados: `NOME.sqlite3.gpg` e `NOME.json.gpg`, cada um por temporário e rename atômico com permissão `0600`. O manifesto externo é portátil: `snapshot.path` contém somente o nome do snapshot, enquanto o manifesto local mantém o caminho absoluto. Falha de qualquer uma das cópias torna a execução malsucedida e registra `external.success=false` e `external.error` no manifesto diário.

Para systemd, o override também precisa conceder escrita no mount, por exemplo `ReadWritePaths=/mnt/storage-externo/crmconsorcio`. O template já declara `GNUPGHOME` e acesso ao keyring. Não coloque chaves privadas ou passphrases no unit nem neste runbook.

## Alertas ntfy

Alertas de falha são opcionais e não possuem endpoint padrão:

```bash
CRM_BACKUP_NTFY_URL=https://ntfy.example.invalid/topico-do-crm
# Opcional, somente quando o tópico exigir autenticação:
CRM_BACKUP_NTFY_TOKEN=valor-fornecido-pelo-gerenciador-de-segredos
```

A URL deve incluir o tópico e usar HTTP ou HTTPS. O token só é aceito junto com a URL. Em produção, use `EnvironmentFile=/etc/crmconsorcio/backup.env` com acesso restrito; não registre o token no versionamento.

## Restore drill isolado

O restore exige o snapshot e seu manifesto `.json` ao lado, além de um diretório absoluto de staging vazio. O destino não pode ser o diretório do banco original nem sobrescrever o snapshot ou qualquer arquivo existente.

```bash
STAGING="$(mktemp -d /tmp/crm-restore-drill.XXXXXX)"
node scripts/restore-drill-sqlite.mjs \
  /var/backups/crmconsorcio/daily/crm-DATA-ID.sqlite3 \
  "$STAGING"
sqlite3 "file:$STAGING/restored.sqlite3?mode=ro" \
  'PRAGMA integrity_check; SELECT count(*) FROM sqlite_master WHERE type = "table";'
```

O comando valida tamanho e SHA-256 antes da cópia, exige as três tabelas do CRM, valida novamente o hash e a integridade no destino e faz o smoke **SQLite read-only**. Ele não inicia a aplicação e não grava no banco original. Remova o staging somente após registrar a evidência.

## Recuperação da cópia externa

Baixe o par `.sqlite3.gpg` e `.json.gpg` com o mesmo nome-base para o mesmo diretório. Em uma máquina de recuperação que possua a private key correspondente, descriptografe ambos preservando os nomes:

```bash
DOWNLOAD="$(mktemp -d /tmp/crm-download-externo.XXXXXX)"
SNAPSHOT=crm-DATA-ID.sqlite3
gpg --homedir /caminho/do/keyring-privado \
  --decrypt "/mnt/storage-externo/crmconsorcio/$SNAPSHOT.gpg" > "$DOWNLOAD/$SNAPSHOT"
gpg --homedir /caminho/do/keyring-privado \
  --decrypt "/mnt/storage-externo/crmconsorcio/$SNAPSHOT.json.gpg" > "$DOWNLOAD/$SNAPSHOT.json"
chmod 600 "$DOWNLOAD/$SNAPSHOT" "$DOWNLOAD/$SNAPSHOT.json"
STAGING="$(mktemp -d /tmp/crm-restore-externo.XXXXXX)"
node scripts/restore-drill-sqlite.mjs "$DOWNLOAD/$SNAPSHOT" "$STAGING"
```

O manifesto externo usa caminho relativo e é resolvido ao lado do snapshot baixado; tamanho e SHA-256 continuam obrigatórios. O restore recusa manifesto de outro arquivo.

## Gate de aplicação em staging

O smoke SQLite read-only não substitui o smoke da aplicação. Para concluir o gate de recuperação, no ambiente de **staging isolado**:

1. configure `DATABASE_URL=file:$STAGING/restored.sqlite3` sem apontar para produção;
2. inicie a aplicação de staging contra essa cópia restaurada;
3. valide health, contagens esperadas e smoke read-only da aplicação;
4. registre a evidência da inicialização e dos checks antes de liberar migração ou rollout.

O script de restore não executa essa etapa. O gate completo só é válido depois que a aplicação iniciou contra a cópia.

Restauração integral em produção exige aprovação explícita, janela controlada e análise das escritas posteriores ao snapshot; nunca é executada automaticamente por estes scripts.

## Testes isolados

Os testes criam bancos e chaves somente sob `mkdtemp`, sem acessar o banco da aplicação:

```bash
node --test tests/backup-sqlite.test.mjs
```

Cobrem backup real, hash, integridade, schema CRM, permissões, promoções, retenção, bloqueio de promoção sem manifesto, lock, configuração parcial, rejeição de destino no mesmo dispositivo, par GPG portátil com restore externo, alerta ntfy local e restore em staging. A cópia GPG é exercitada em função isolada porque os diretórios temporários do teste ficam no mesmo dispositivo; a validação de mount é testada separadamente.

## Agendamento

Os templates versionados são:

- `deploy/systemd/crmconsorcio-backup.service`;
- `deploy/systemd/crmconsorcio-backup.timer`.

Eles não são instalados nem habilitados pelo repositório. Antes de qualquer instalação operacional, revise usuário, caminhos, mount externo e permissões. O timer está configurado para execução diária às 02:30, com atraso aleatório e `Persistent=true`.
