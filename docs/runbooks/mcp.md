# Runbook operacional do MCP

Este runbook descreve diagnóstico e recuperação do comportamento alvo do MCP. Ele não presume que `/api/mcp` já esteja implantado ou ativo. Confirme release, ambiente e flags antes de agir.

## Escopo e responsáveis

- **Produção:** `/var/www/crmconsorcio`, serviço `crmconsorcio`, porta `3333`.
- **Staging isolado:** `/var/www/crmconsorcio-staging`, serviço `crmconsorcio-staging`, porta `3334`.
- **Owner operacional:** responsável autorizado pelo deploy e pelo systemd.
- **Owners de credenciais:** cada titular para as próprias keys; EMPRESA para revogação administrativa na própria empresa.
- **Alertas:** usar o canal configurado em `docs/runbooks/backup-restauracao.md`; registrar release, horário, correlação e responsável no chamado.

Nenhum agente auxiliar executa deploy, restart, migração ou escrita em produção. Testes de mutação, restore e rotação usam staging isolado; produção recebe somente health checks e smoke read-only. Não execute teste destrutivo em tenant real.

Nunca copie para logs ou chamados valores de `Authorization`, API keys, hashes completos, `API_KEY_PEPPER`, bodies, prompts ou payloads sensíveis. Os exemplos usam apenas placeholders.

## Estado seguro e ativação por fases

Defaults seguros:

```dotenv
MCP_ENABLED="false"
MCP_TOOLS_ENABLED=""
MCP_MODE="shadow"
```

A tool efetiva depende da interseção entre allowlist global, agente publicado, modo e permissões atuais do titular. A sequência é:

1. `shadow`: initialize/listagens; chamadas retornam `SHADOW_ONLY`, sem domínio.
2. `read`: somente tools `read`.
3. `approved_write`: toda mutação exige aprovação válida.
4. `full_write`: somente `write` pode ser autônoma; `sensitive`, `destructive` e `financial_write` continuam com aprovação.

Amplie `MCP_TOOLS_ENABLED` por capability e somente após evidência da fase anterior. Backup, migração e restore seguem `docs/runbooks/implantacao-mcp.md` e `docs/runbooks/backup-restauracao.md`.

## Diagnóstico

### 1. Delimitar sem expor segredos

Registre:

- release e ambiente;
- horário, método MCP, tool e correlation ID;
- código HTTP/erro MCP e duração;
- modo e presença/ausência do nome da tool na allowlist, sem publicar configuração secreta;
- prefixo público e ID da key, quando autorizado, nunca o segredo;
- agente e versão publicada, titular e empresa somente no histórico autorizado.

Consulte o histórico MCP por correlação e os logs redigidos do serviço:

```bash
journalctl -u crmconsorcio --since "-30 min" --no-pager
journalctl -u crmconsorcio --since "-30 min" --no-pager | grep '<correlation-id>'
```

Se precisar alterar ou reproduzir uma mutação, pare e use staging. Não repita escritas contra produção para “confirmar” o erro.

### 2. Mapear sintoma à causa

| Sintoma | Verificações e ação segura |
|---|---|
| Endpoint indisponível | Confirme que a release contém o adapter, `MCP_ENABLED=true`, HTTPS, Host/Origin, proxy e serviço. Se a release ainda não contém o endpoint, isso é pendência de implantação, não falha de credencial |
| `401` + `WWW-Authenticate: Bearer` | Confira ausência/formato do Bearer, expiração, revogação, titular inativo e pepper correto no ambiente. Não registre o token; após rotação, o segredo antigo deve falhar |
| `403` ou recurso não encontrado | Verifique perfil/cargo/PDV atuais, visibilidade do agente e escopo. GERENTE sem PDV deve falhar fechado; não use outra key nem amplie escopo para contornar |
| `tools/list` vazio | Confirme agente publicado, ativo e visível no header ou no padrão da key; allowlist não vazia; modo e permissões do titular. Sem agente válido, catálogo vazio é o comportamento esperado |
| Tool ausente ou method/tool not found | Compare o nome/versionamento com a allowlist e a versão publicada do agente. Não trate uma tool hipotética de WhatsApp como ausência indevida: ela não pertence à superfície |
| `SHADOW_ONLY` | Fase `shadow`: não houve consulta nem mutação. Avance para `read` somente pelo processo de rollout |
| `READ_ONLY_MODE` | Fase `read`: a tool não é `read`. Não altere a tool para burlar o modo |
| `APROVACAO_NECESSARIA` | Revise no histórico o resumo redigido, key, agente/versão, tool/versão, recurso e expiração. Após aprovar, repita os argumentos e UUID originais com `aprovacao_id` |
| `409`, aprovação rejeitada ou mismatch | Verifique alteração de argumentos, key, agente, tool, recurso ou `chave_idempotencia`; expiração de 15 minutos, revogação e consumo anterior. Não force nova tentativa com outro UUID para contornar divergência |
| `413` | Body excede o limite configurado pela release; nenhuma tool deve ter executado. Reduza a requisição dentro do contrato. Upload aceita somente PDF base64 `application/pdf` até 10 MB decodificados |
| `429` | Respeite `Retry-After`. Cotas por key: 120 leituras/min e 30 escritas/min; críticas contam como escrita. Investigue loops/retries antes de considerar mudança de política |
| Falha de exportação | Exige EMPRESA e aprovação `sensitive`; confira limite de 100 MB, TTL de 15 minutos e leitura única. Nunca exponha caminho do servidor nem dados de WhatsApp |
| Locks SQLite, latência ou erros após escrita | Reduza imediatamente a fase/allowlist, observe duração e taxa de erro por tool. Não aumente retries nem execute restore automático |
| Suspeita de outbound WhatsApp | Desligue MCP imediatamente e preserve logs/auditoria redigidos. O comportamento alvo não chama Evolution nem dispara automação; movimento só pode cancelar internamente agendamentos incompatíveis do próprio lead, atomicamente |

Para erros inesperados, o cliente deve receber erro genérico com correlation ID; detalhes permanecem somente no log interno redigido. Auditoria deve mostrar início/fim e decisão. Em mutações, falha da auditoria final exige rollback da transação.

## Rollback por flags

### Interrupção imediata

Em regressão, suspeita de segurança ou efeito externo inesperado:

1. Defina `MCP_ENABLED=false` no `.env` do ambiente afetado.
2. Esvazie `MCP_TOOLS_ENABLED` para impedir reexposição acidental na reativação.
3. Reinicie somente o serviço correspondente e observe os logs.

Produção:

```bash
cd /var/www/crmconsorcio
sudo systemctl restart crmconsorcio
journalctl -u crmconsorcio -n 100 --no-pager
```

Desligar o endpoint não revoga keys nem apaga auditoria. Não faça restore de banco como reação automática.

### Redução parcial

Se o problema estiver limitado a uma fase ou capability:

- remova somente a tool afetada de `MCP_TOOLS_ENABLED`; ou
- retorne `full_write` → `approved_write` → `read` → `shadow`, uma fase por vez, preservando evidências.

Reinicie o serviço após alterar o ambiente. Reative somente após correção e validação em staging. O smoke de produção continua read-only.

### Rollback de release

Se as flags não bastarem, restaure a release anterior pelo procedimento em `docs/runbooks/implantacao-mcp.md`, mantendo o schema aditivo. Não faça drop/rename como rollback. Restore integral de produção exige aprovação explícita, janela controlada e análise das escritas posteriores ao snapshot.

## Rotação de uma API key

A rotação pelo titular cria novo ID e segredo e revoga atomicamente a key antiga, sem sobreposição:

1. Confirme todos os clientes que usam a key e agende a troca.
2. Execute a rotação na UI autenticada; copie o novo segredo na única exibição.
3. Atualize clientes, incluindo o agente padrão da nova key quando necessário.
4. Verifique que a key antiga recebe `401` na requisição seguinte e que a nova executa somente o smoke autorizado.

Impactos esperados:

- o segredo antigo não pode ser recuperado nem permanece válido em paralelo;
- key antiga e nova têm IDs distintos na auditoria e no rate limit;
- aprovações pendentes e idempotência são vinculadas à key antiga e não migram; uma mutação ainda necessária deve ser revista e solicitada novamente pela nova key;
- perda do novo segredo exige outra rotação.

EMPRESA pode revogar keys de funcionários da empresa, mas não criar/rotacionar em nome deles nem obter segredos. Revogação, expiração ou inativação do titular deve bloquear a requisição seguinte sem exigir restart.

## Rotação de `API_KEY_PEPPER`

O pepper protege o HMAC-SHA-256 das keys e deve ser guardado fora do repositório, em cofre/`EnvironmentFile` com acesso restrito e recuperação separada do banco. Sem o pepper correto, criação e validação de keys devem falhar explicitamente em produção, sem fallback inseguro.

**Impacto:** o desenho atual não define key ring nem pepper anterior. Substituir `API_KEY_PEPPER` impede a validação de **todas as keys existentes**, mesmo que seus metadados continuem ativos, e causa `401`. Aprovações vinculadas a elas não podem ser consumidas por novas keys. Portanto, rotação de pepper é uma operação planejada de invalidação global, não equivalente a reiniciar o serviço.

### Preparar e ensaiar

1. Confirme owner, janela, comunicação aos titulares e procedimento para cada titular criar/rotacionar keys pela sessão web após a troca.
2. Verifique backup válido e restore ensaiado; preserve separadamente o pepper atual no cofre para recuperação, sem copiá-lo para terminal ou chamado.
3. Ensaie em staging isolado com keys descartáveis. Confirme invalidação das antigas, emissão das novas e ausência de segredos nos logs.
4. Desligue MCP com `MCP_ENABLED=false` e `MCP_TOOLS_ENABLED` vazio antes da troca.

### Executar

1. Gere um valor novo, aleatório e de alta entropia diretamente no destino protegido, sem imprimi-lo. Exemplo para um arquivo temporário com acesso restrito; depois transfira-o pelo mecanismo segredo do ambiente e remova o temporário com segurança:

   ```bash
   umask 077
   openssl rand -hex 32 > /caminho/protegido/novo-pepper
   ```

2. Substitua `API_KEY_PEPPER` somente no armazenamento de ambiente autorizado, sem editar `.env.example` nem documentar o valor.
3. Reinicie o serviço com MCP ainda desligado e confirme que não há erro de configuração nem segredo nos logs.
4. Pelas sessões web autorizadas, emita as keys de substituição e atualize os clientes. As keys antigas não podem ser recuperadas ou convertidas.
5. Habilite inicialmente `MCP_MODE=read` com uma allowlist mínima e `MCP_ENABLED=true`, reinicie e faça apenas smoke read-only. Retome as fases seguintes pelo rollout normal.
6. Registre janela, release, owners, quantidade de keys afetadas/substituídas e evidências, sem identificadores secretos.

Se a troca falhar **antes** de emitir qualquer key nova, o responsável pode restaurar o pepper anterior pelo cofre e reiniciar, mantendo MCP desligado até validar. Depois de emitir keys com o novo pepper, não alterne novamente sem repetir o planejamento: restaurar o anterior invalidaria as keys novas.

## Evidências e encerramento

Registre release, flags/modo, horário, owner, correlação, diagnóstico, ação, resultado e smoke. Para migração ou incidente com dados, anexe também snapshot/manifesto e evidência de restore aplicável. Nenhuma evidência pode conter segredos ou payload sensível.
