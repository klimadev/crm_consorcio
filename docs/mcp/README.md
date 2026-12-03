# MCP pessoal do CRM Consórcio

Este guia descreve o **comportamento alvo** da integração MCP e a ativação progressiva por release. Ele não confirma que `/api/mcp` já esteja implantado ou disponível em um ambiente. Antes de conectar um cliente, confirme a release e a fase de rollout com o responsável pelo deploy.

Os defaults seguros são `MCP_ENABLED=false`, `MCP_TOOLS_ENABLED` vazio e `MCP_MODE=shadow`. Em produção, o endpoint deve usar HTTPS, validar Host/Origin e operar por Streamable HTTP stateful: o `initialize` cria uma sessão em memória, devolve `Mcp-Session-Id` e as requisições seguintes reutilizam essa sessão. O contexto da API key é revalidado em toda requisição, a sessão tem TTL configurável por `MCP_SESSION_TTL_MS` (padrão 30 minutos) e o processo mantém no máximo `MCP_MAX_SESSIONS` sessões (padrão 128).

## Preparar a credencial

Quando a funcionalidade estiver disponível na release, abra `/agentes?secao=conexao` no CRM. O assistente permite escolher Claude Code, Cursor ou outro cliente MCP, preparar um perfil publicado, criar a chave pessoal e copiar a configuração correspondente. Enquanto o segredo recém-criado estiver disponível em memória, o assistente também pode validar o endpoint e a credencial com `initialize` e `tools/list`; esse teste não confirma a configuração do cliente local.

O segredo completo aparece somente uma vez: o CRM armazena prefixo público e HMAC-SHA-256 com pepper de servidor, nunca o segredo recuperável. Ele não é persistido na URL ou no armazenamento do navegador. Depois de ocultá-lo, use este guia para rever a configuração e consulte os metadados de último uso na listagem de chaves.

Use variáveis locais ou o gerenciador de segredos do cliente. Não versione a key, não a coloque em prompts, tickets ou logs e não a compartilhe entre titulares. Nos exemplos:

- `CRM_MCP_URL=https://crm.seu-dominio.example/api/mcp`
- `CRM_API_KEY=<segredo-exibido-uma-vez>`
- `CRM_MCP_AGENT_ID=<uuid-do-agente>` é opcional; sem ele, vale o agente padrão da key.

A autorização usa `Authorization: Bearer <api_key>`. A key não amplia privilégios: perfil, cargo, PDV, empresa e estado ativo do titular são revalidados em cada requisição.

## Configurar clientes

### Claude Code

Com as variáveis acima definidas no ambiente do shell:

```bash
claude mcp add --transport http crm-consorcio "$CRM_MCP_URL" \
  --header "Authorization: Bearer $CRM_API_KEY" \
  --header "X-MCP-Agent-ID: $CRM_MCP_AGENT_ID"
claude mcp get crm-consorcio
```

Para usar somente o agente padrão da key, omita o segundo `--header`. A configuração adicionada com sucesso não prova que o servidor esteve ativo; verifique a conexão e o catálogo.

Referência: [Claude Code — MCP](https://code.claude.com/docs/en/mcp).

### Cursor

Configure `.cursor/mcp.json` no projeto ou `~/.cursor/mcp.json` para uso global:

```json
{
  "mcpServers": {
    "crm-consorcio": {
      "url": "https://crm.seu-dominio.example/api/mcp",
      "headers": {
        "Authorization": "Bearer ${env:CRM_API_KEY}",
        "X-MCP-Agent-ID": "${env:CRM_MCP_AGENT_ID}"
      }
    }
  }
}
```

Defina as variáveis no ambiente em que o Cursor executa. Remova `X-MCP-Agent-ID` para usar o agente padrão. Não salve o segredo literal no `mcp.json` de um projeto versionado.

Referência: [Cursor — MCP](https://cursor.com/docs/mcp).

### OpenAI Responses API

A OpenAI e o CRM exigem credenciais diferentes: `OPENAI_API_KEY` autentica a API da OpenAI; `CRM_API_KEY` autentica o MCP do CRM.

```bash
curl https://api.openai.com/v1/responses \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $OPENAI_API_KEY" \
  --data '{
    "model": "gpt-5",
    "tools": [{
      "type": "mcp",
      "server_label": "crm_consorcio",
      "server_url": "https://crm.seu-dominio.example/api/mcp",
      "headers": {
        "Authorization": "Bearer '"$CRM_API_KEY"'",
        "X-MCP-Agent-ID": "'"$CRM_MCP_AGENT_ID"'"
      },
      "require_approval": "always"
    }],
    "input": "Liste os leads visíveis e resuma a distribuição por estágio."
  }'
```

Remova `X-MCP-Agent-ID` para usar o padrão. `require_approval` controla a confirmação no cliente OpenAI e **não substitui** a aprovação persistida do CRM. O modelo e a conta usados precisam oferecer suporte à tool MCP.

Referência: [OpenAI — MCP servers](https://developers.openai.com/api/docs/guides/tools-connectors-mcp).

## Conferir o protocolo com `curl`

Os exemplos seguintes são testes de contrato para um ambiente cuja release e fase já tenham sido confirmadas. Clientes MCP normalmente fazem esse fluxo pelo SDK. As respostas Streamable HTTP podem ser JSON ou SSE.

Defina os headers comuns sem gravar o token nos comandos versionados:

```bash
export CRM_MCP_URL="https://crm.seu-dominio.example/api/mcp"
export CRM_API_KEY="<segredo-exibido-uma-vez>"
export CRM_MCP_AGENT_ID="<uuid-do-agente>"
```

### `initialize`

```bash
curl -N -X POST "$CRM_MCP_URL" \
  -H "Authorization: Bearer $CRM_API_KEY" \
  -H "X-MCP-Agent-ID: $CRM_MCP_AGENT_ID" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  --data '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "initialize",
    "params": {
      "protocolVersion": "2025-03-26",
      "capabilities": {},
      "clientInfo": { "name": "crm-mcp-smoke", "version": "1.0.0" }
    }
  }'
```

Um cliente com estado de protocolo deve então enviar `notifications/initialized`.

Guarde o valor do header de resposta `Mcp-Session-Id` e envie-o como `Mcp-Session-Id` em todas as requisições seguintes da mesma sessão. Sessão desconhecida ou expirada retorna `404`; credencial incompatível com a sessão retorna `403`.

### `tools/list`

```bash
curl -N -X POST "$CRM_MCP_URL" \
  -H "Authorization: Bearer $CRM_API_KEY" \
  -H "X-MCP-Agent-ID: $CRM_MCP_AGENT_ID" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "Mcp-Session-Id: $CRM_MCP_SESSION_ID" \
  --data '{
    "jsonrpc": "2.0",
    "id": 2,
    "method": "tools/list",
    "params": {}
  }'
```

### `tools/call`

Exemplo de leitura, adequado ao smoke quando a fase `read` ou posterior e a tool estiverem habilitadas:

```bash
curl -N -X POST "$CRM_MCP_URL" \
  -H "Authorization: Bearer $CRM_API_KEY" \
  -H "X-MCP-Agent-ID: $CRM_MCP_AGENT_ID" \
  -H "Content-Type: application/json" \
  -H "Mcp-Session-Id: $CRM_MCP_SESSION_ID" \
  -H "Accept: application/json, text/event-stream" \
  --data '{
    "jsonrpc": "2.0",
    "id": 3,
    "method": "tools/call",
    "params": {
      "name": "crm_leads_list",
      "arguments": {}
    }
  }'
```

Sem credencial válida, o comportamento alvo é `401` com `WWW-Authenticate: Bearer`. Body acima do limite configurado deve produzir `413` antes de qualquer tool; excesso de cota produz `429` com `Retry-After`.

## Seleção do agente e catálogo

Cada requisição seleciona o agente por `X-MCP-Agent-ID`. Se o header estiver ausente, seleciona `agente_padrao_id` da API key. O agente precisa estar publicado, ativo e visível ao titular:

- `PESSOAL`: somente o criador;
- `EMPRESA`: usuários da mesma empresa podem executar, mas sempre com as próprias permissões, nunca com as do criador.

Sem agente válido, `tools/list` retorna um catálogo vazio e `tools/call` é negado sem consultar o domínio. O catálogo efetivo é a interseção entre:

1. allowlist global `MCP_TOOLS_ENABLED`;
2. tools e versão publicadas no agente;
3. modo `MCP_MODE`;
4. permissões atuais do titular e escopo de empresa/PDV.

| `MCP_MODE` | Comportamento alvo |
|---|---|
| `shadow` | initialize e listagens; `tools/call` registra intenção redigida e retorna `SHADOW_ONLY`, sem consultar ou mutar domínio |
| `read` | somente leituras; outras classes retornam `READ_ONLY_MODE` |
| `approved_write` | leituras e mutações somente com aprovação válida |
| `full_write` | `write` pode seguir a autonomia do agente; classes críticas continuam exigindo aprovação |

A ativação ocorre por fases, com evidência da fase anterior: `shadow` → `read` → `approved_write` → `full_write`, adicionando tools à allowlist por capability. Não ative todas as fases de uma vez.

## Aprovação e idempotência
`chave_idempotencia` é opcional no schema. Quando ausente, o servidor gera um UUID automaticamente (ou usa o header `Idempotency-Key` se válido). Leituras são autônomas.


- `write` usa `APROVAR` por padrão e só pode ser autônoma quando agente e `full_write` permitirem.
- `sensitive`, `destructive` e `financial_write` sempre exigem aprovação, inclusive em `full_write`.

Quando necessário, o fluxo alvo é:
1. A primeira chamada não muta dados e retorna `APROVACAO_NECESSARIA`, `solicitacao_id`, ação, recurso, resumo redigido, expiração e correlation ID.
2. O titular autorizado revisa e aprova a solicitação no histórico do CRM em até 15 minutos.
3. O cliente repete a mesma tool, com os mesmos argumentos de domínio, a mesma `chave_idempotencia` e o `aprovacao_id` aprovado.
A aprovação é vinculada à key, agente/versão, tool/versão, recurso, idempotência e SHA-256 dos argumentos canônicos. Ela é de uso único e é consumida na mesma transação da mutação. Alteração de qualquer vínculo, expiração, revogação ou replay rejeita a operação sem efeito. Repetir uma operação já concluída com a mesma chave e argumentos retorna o resultado anterior sem duplicar efeitos.

## Limites e retenção

| Item | Limite ou comportamento alvo |
|---|---|
| Body MCP | Limite configurado pela release; excesso retorna `413` antes da execução. O valor não deve ser presumido a partir do limite do PDF |
| Upload | `crm_document_upload`: somente PDF base64, MIME `application/pdf`, máximo **10 MB decodificados**; URLs e caminhos locais são rejeitados |
| Exportação | `crm_backup_export`: somente EMPRESA e com aprovação; SQLite sanitizado de até **100 MB**, URI MCP temporária com TTL de **15 minutos**, leitura única ou expiração remove o recurso; nunca expõe caminho do servidor |
| Rate limit | Por API key: **120 leituras/minuto** e **30 escritas/minuto**, em janelas separadas; `sensitive`, `destructive` e `financial_write` contam como escrita |
| Auditoria | Retenção de **365 dias**, limpeza diária em lotes de **1.000 registros** |

A exportação contém somente o tenant autorizado, sem anexos, mídia ou segredos de WhatsApp/Evolution, e passa por `VACUUM` após a sanitização. Auditoria e logs guardam correlação, decisões e metadados necessários, sem bearer token, segredo, hash completo, pepper, body bruto ou payload sensível.

## Revogação, rotação e perda da key

- O titular pode revogar ou rotacionar as próprias keys. EMPRESA pode listar metadados e revogar keys de funcionários da própria empresa, mas não criar/rotacionar por eles nem recuperar segredos.
- Revogação ou expiração faz a requisição seguinte falhar com `401`; inativação do titular também bloqueia o acesso.
- Rotação cria **novo ID e novo segredo** e revoga atomicamente a antiga, sem janela de sobreposição. O segredo novo aparece uma única vez.
- Atualize imediatamente todos os clientes. Aprovações e registros de idempotência vinculados à key antiga não são transferidos para a nova.
- Se o segredo for perdido, não há recuperação: faça nova rotação. A troca do pepper de servidor é um procedimento distinto, com impacto em todas as keys, descrito no runbook.

## WhatsApp fora do MCP

Não existem tools MCP para listar, ler, enviar, agendar, aprovar, configurar ou exportar WhatsApp, instâncias, conversas, mensagens, mídia ou automações. Tentativas de chamar tools hipotéticas desse domínio devem retornar method/tool not found.

Ao mover um lead, o MCP não chama Evolution nem dispara automação `LEAD_STAGE_CHANGED`. Como proteção interna e transacional, ele pode cancelar apenas agendamentos `PENDENTES`/`PROCESSANDO` incompatíveis do próprio lead, sem expor seus dados ou conteúdo. Se essa proteção falhar, a movimentação inteira falha.

## Diagnóstico e operação

Guarde o correlation ID de erros e consulte o histórico autorizado. Para indisponibilidade, catálogo vazio, códigos `401/403/404/409/413/429`, locks SQLite, rollback e rotação de pepper, siga [Runbook operacional do MCP](../runbooks/mcp.md). Deploy e ativação por fases seguem [Implantação e rollback do MCP](../runbooks/implantacao-mcp.md).
