# Staging isolado

O staging usa `/var/www/crmconsorcio-staging`, porta `3334` e banco, uploads, diretório temporário, dependências, build e `.env` próprios. A produção permanece em `/var/www/crmconsorcio`, porta `3333`.

O preparo não copia `.env*`, bancos SQLite/WAL/SHM/backups, uploads, `.git`, `node_modules`, `.next` nem arquivos temporários. O `.env` gerado contém segredos novos e aleatórios, outbound desabilitado, MCP em `shadow` sem tools e credenciais Evolution/OpenAI invalidadas. Não registre nem divulgue o conteúdo desse arquivo.

## Preparar

Execute a partir do código já integrado:

```bash
cd /var/www/crmconsorcio
node scripts/preparar-staging.mjs /var/www/crmconsorcio-staging
```

Para instalar as dependências próprias com o lockfile congelado:

```bash
node scripts/preparar-staging.mjs /var/www/crmconsorcio-staging --install
```

Se o target existir e não estiver vazio, o comando falha. `--replace` remove explicitamente todo o conteúdo do target antes de recriá-lo; confira o caminho antes de usar essa opção:

```bash
node scripts/preparar-staging.mjs /var/www/crmconsorcio-staging --replace --install
```

O target deve ser absoluto e não pode sobrepor o source nem `/var/www/crmconsorcio`. Nenhum serviço é instalado, habilitado ou iniciado pelo script.

## Migrar, compilar e validar

Com dependências instaladas, aplique as migrations somente ao banco vazio de staging e gere o build próprio:

```bash
cd /var/www/crmconsorcio-staging
corepack pnpm exec prisma migrate deploy
corepack pnpm exec prisma generate
chown www-data:www-data prisma/dev.db && chmod 600 prisma/dev.db
corepack pnpm build
node scripts/validar-isolamento-staging.mjs /var/www/crmconsorcio-staging
```

O validator falha se o `.env` estiver ausente ou compartilhado, o ambiente não for `staging`, o banco/uploads/tmp estiverem fora do isolamento, outbound ou MCP estiverem habilitados, credenciais externas não estiverem invalidadas ou a porta não for `3334`. Também exige banco regular, compara `dev`+`ino` do banco e do `.env` com produção e rejeita `JWT_SECRET` ou `INTERNAL_AUTOMATION_TOKEN` reutilizados, sem exibir seus valores. Se os arquivos de produção existirem mas não puderem ser validados, a verificação falha.

Não reative `experimental.turbopackFileSystemCacheForBuild`: nesse ambiente, a flag fez o Next 16.1.6 exceder 600 segundos em `Collecting page data`. Os builds completos passaram após sua remoção.

## Unit systemd

O template está em `deploy/systemd/crmconsorcio-staging.service` e referencia exclusivamente o target e o `EnvironmentFile` de staging na porta `3334`.

Somente após migrations, build e validação, a ativação pode ser feita pelo responsável pelo deploy:

```bash
sudo chown -R www-data:www-data /var/www/crmconsorcio-staging
sudo install -m 0644 /var/www/crmconsorcio-staging/deploy/systemd/crmconsorcio-staging.service /etc/systemd/system/crmconsorcio-staging.service
sudo systemctl daemon-reload
sudo systemctl enable --now crmconsorcio-staging.service
sudo systemctl status crmconsorcio-staging.service --no-pager
```

Esses comandos de ativação não fazem parte do preparo automatizado. Para atualizar staging posteriormente, pare somente `crmconsorcio-staging.service`, preserve o `.env` e o banco de staging quando necessário e nunca execute `--replace` contra produção.

## Verificação local dos scripts

A suíte usa apenas diretórios temporários, inclui fixtures negativas e não acessa banco ou serviço real:

```bash
node --check scripts/preparar-staging.mjs
node --check scripts/validar-isolamento-staging.mjs
node --test tests/staging.test.mjs
```
