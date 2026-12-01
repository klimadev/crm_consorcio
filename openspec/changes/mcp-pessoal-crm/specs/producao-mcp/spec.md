## ADDED Requirements

### Requirement: MUST — Staging isolado de produção
Antes da primeira alteração de schema ou rollout MCP, MUST existir staging em diretório de release próprio, com serviço systemd, porta, `DATABASE_URL`, diretório de uploads, diretório temporário e build `.next` separados de produção. Staging MUST NOT apontar para o banco, arquivos ou credenciais externas de produção.

#### Scenario: inicialização isolada
- **WHEN** staging inicia
- **THEN** ele MUST validar que porta, caminho do banco e diretórios diferem de produção e falhar se houver compartilhamento acidental

#### Scenario: build de staging
- **WHEN** uma versão é construída ou testada
- **THEN** o build MUST NOT sobrescrever `.next`, `node_modules`, banco ou uploads usados pelo serviço de produção

#### Scenario: efeitos externos
- **WHEN** staging recebe uma cópia de dados
- **THEN** jobs, webhooks, Evolution e qualquer outbound DEVEM estar desabilitados e credenciais reais substituídas por valores inválidos controlados

### Requirement: MUST — Backup consistente e recorrente do banco em uso
O banco de produção MUST ter snapshot diário consistente via `VACUUM INTO` em conexão read-only, nunca cópia simples do arquivo com WAL ativa. Também MUST existir snapshot imediatamente antes de cada migração de schema/dados e antes de qualquer operação de risco.

#### Scenario: snapshot diário
- **WHEN** a rotina diária executa
- **THEN** ela MUST gerar arquivo fora do webroot, manifesto com timestamp/tamanho/SHA-256 e permissões restritas, sem interromper o serviço

#### Scenario: retenção
- **WHEN** novos snapshots são confirmados
- **THEN** DEVEM ser mantidos 14 diários, 8 semanais e 12 mensais, com remoção somente após validar o sucessor

#### Scenario: cópia externa configurada
- **WHEN** storage externo e chave GPG são configurados
- **THEN** snapshot e manifesto criptografados DEVEM ser enviados para dispositivo separado em até 24 horas; falha MUST gerar alerta

#### Scenario: operação somente no disco local
- **WHEN** o usuário aceita o risco de perda do servidor inteiro
- **THEN** snapshots locais fora do webroot, com integridade, retenção e restauração testada, são suficientes para liberar migrações; storage externo/GPG é opcional e sua ausência NÃO bloqueia a migração

### Requirement: MUST — Integridade e restauração comprovadas
Backup sem restauração testada NÃO conta como evidência de recuperação. Todo snapshot MUST passar por `PRAGMA integrity_check`; restauração isolada MUST ocorrer mensalmente e antes da primeira migração de uma release.

#### Scenario: restore drill
- **WHEN** um snapshot é restaurado em staging isolado
- **THEN** a aplicação MUST iniciar contra essa cópia, validar contagens/integridade e executar smoke read-only sem modificar produção

#### Scenario: backup inválido
- **WHEN** checksum, integridade ou restauração falha
- **THEN** o backup MUST ser marcado inválido, alerta MUST ser emitido e nenhuma migração MUST prosseguir com ele como proteção

### Requirement: MUST — Gate de migração preservadora
Mudanças de schema DEVEM seguir expandir → migrar → verificar → contrair somente em release posterior autorizada. A primeira versão MUST ser aditiva, sem drop/rename de colunas ou tabelas existentes.

#### Scenario: antes da migração
- **WHEN** `prisma migrate deploy` é candidato em produção
- **THEN** backup válido, restore testado da mesma base, migração ensaiada em staging e plano de rollback DEVEM estar registrados antes da execução

#### Scenario: falha parcial
- **WHEN** migração ou verificação falha
- **THEN** o rollout MUST parar, a feature permanecer desligada e o estado MUST ser diagnosticado sem comandos destrutivos automáticos

#### Scenario: restauração de produção
- **WHEN** restaurar o banco inteiro é considerado
- **THEN** exige aprovação explícita, janela controlada e avaliação de perda de escritas posteriores; MUST NOT ser rollback automático de aplicação

### Requirement: MUST — Deploy e rollback com blast radius mínimo
Cada release MUST passar por staging, manter MCP desabilitado por padrão e usar rollout por capability. Produção MUST NOT receber testes destrutivos nem migração direta sem os gates anteriores.

#### Scenario: deploy aprovado
- **WHEN** todos os gates passam
- **THEN** o deploy MUST aplicar migração aditiva quando aplicável antes de `pnpm build && systemctl restart crmconsorcio`, seguido imediatamente de health check e smoke read-only com logs observados

#### Scenario: regressão de aplicação
- **WHEN** o smoke ou a observação inicial detecta regressão
- **THEN** MCP MUST ser desligado e a release anterior restaurada sem exigir rollback destrutivo do schema aditivo

#### Scenario: ativação progressiva
- **WHEN** uma fase está estável
- **THEN** somente a próxima fase `shadow`, `read`, `approved_write` ou `full_write` MUST ser habilitada, com evidência da fase anterior e possibilidade imediata de retorno por flag

### Requirement: MUST — Runbook e alertas operacionais
O runbook MUST registrar caminhos, owners, comandos, backups, restore, migração, rollback, rotação de pepper e contatos de alerta, sem conter segredos.

#### Scenario: falha de backup ou storage
- **WHEN** rotina diária ou espaço em disco falha, ou a cópia externa configurada falha
- **THEN** alerta MUST ser enviado e migrações DEVEM permanecer bloqueadas até nova evidência válida; ausência da configuração externa NÃO é uma falha

#### Scenario: auditoria de release
- **WHEN** uma release é concluída ou revertida
- **THEN** DEVEM ser registrados versão, horário, backup usado, checks, modo MCP e resultado do smoke
