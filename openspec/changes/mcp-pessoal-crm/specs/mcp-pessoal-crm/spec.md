## ADDED Requirements

### Requirement: MUST — Endpoint MCP autenticado e stateless
O sistema MUST expor o endpoint MCP em `/api/mcp` usando Streamable HTTP e o SDK oficial TypeScript. O endpoint MUST operar em modo stateless, sem depender de `Mcp-Session-Id` persistido em memória.

#### Scenario: inicialização válida
- **WHEN** um cliente envia uma requisição MCP válida com `Authorization: Bearer <api_key>`
- **THEN** o servidor MUST inicializar o protocolo e listar somente as tools habilitadas para a credencial e para o perfil solicitado

#### Scenario: requisição sem credencial
- **WHEN** uma requisição MCP chega sem API key válida
- **THEN** o servidor MUST responder 401 com `WWW-Authenticate: Bearer`, sem executar tools

#### Scenario: transporte stateless
- **WHEN** duas requisições MCP são enviadas sem cabeçalho de sessão
- **THEN** cada uma MUST ser processada sem estado compartilhado entre clientes

#### Scenario: corpo excessivo
- **WHEN** o body MCP excede o limite configurado
- **THEN** o servidor MUST responder 413 antes de executar qualquer tool

### Requirement: MUST — Catálogo explícito de tools CRM
O servidor MCP MUST expor tools exclusivamente por allowlist versionada. Cada tool MUST declarar nome, descrição, input schema, output, categoria de efeito e implementação no núcleo de domínio.

#### Scenario: tool não habilitada
- **WHEN** uma tool não está habilitada pela configuração ou pelo perfil do agente
- **THEN** o servidor MUST responder erro MCP de method/tool not found sem executar código de domínio

#### Scenario: tool existente mas bloqueada pelo perfil
- **WHEN** uma tool está habilitada globalmente mas não faz parte das tools permitidas pelo agente
- **THEN** o servidor MUST responder erro estruturado de permissão sem revelar dados do recurso

#### Scenario: schema inválido
- **WHEN** os argumentos de uma tool não satisfazem seu schema Zod
- **THEN** o servidor MUST devolver erro de validação com campo problemático, sem chamar o núcleo de domínio

### Requirement: MUST — Cobertura das ferramentas CRM sem WhatsApp
A allowlist MCP MUST cobrir as capacidades CRM que o titular pode executar pela aplicação web, respeitando seu perfil: leads, funil, produtos do lead, parcelas, financeiro, pendências, metas, equipe, PDVs, catálogo de produtos, resumo, relatórios, upload de documento e exportação permitida.

#### Scenario: listar leads
- **WHEN** o cliente chama `crm_leads_list`
- **THEN** a tool MUST retornar somente leads visíveis ao titular segundo perfil, empresa e PDV

#### Scenario: mover lead
- **WHEN** o cliente chama `crm_lead_move`
- **THEN** a tool MUST mover o lead visível ao titular, aplicando as regras de estágios e motivo de perda, sem criar mensagem ou executar automação outbound de WhatsApp

#### Scenario: adicionar nota ao lead
- **WHEN** o cliente chama `crm_lead_update` com observações
- **THEN** a tool MUST persistir a observação no campo de notas do lead visível ao titular

#### Scenario: registrar pagamento
- **WHEN** o cliente chama `crm_parcel_pay` para parcela visível ao titular
- **THEN** a tool MUST registrar o pagamento e invalidar o cache de recebimentos

### Requirement: MUST — WhatsApp fora da superfície MCP
Nenhuma tool MCP MUST listar, obter, criar, editar, excluir, enviar, ler, baixar, agendar, aprovar, configurar ou reportar dados de WhatsApp, instâncias, conversas, mensagens, mídia ou automações.

#### Scenario: listar tools
- **WHEN** um cliente lista as tools MCP
- **THEN** a resposta MUST conter nenhuma tool cujo nome ou descrição permita operação de WhatsApp

#### Scenario: tentativa por tool inexistente
- **WHEN** o cliente chama uma tool de WhatsApp hipotética
- **THEN** o servidor MUST responder method/tool not found e MUST NOT tocar o banco de WhatsApp

#### Scenario: movimento de lead
- **WHEN** `crm_lead_move` move um lead que possui automação de estágio
- **THEN** a operação MUST alterar o lead e cancelar internamente apenas agendamentos PENDENTES/PROCESSANDO incompatíveis do próprio lead, sem expor seus dados, criar mensagem, criar agendamento, chamar Evolution ou disparar automação outbound

#### Scenario: falha na proteção de movimento
- **WHEN** o cancelamento interno de segurança não puder ser confirmado
- **THEN** a movimentação e o cancelamento DEVEM falhar atomicamente

### Requirement: MUST — Aprovação ligada à operação e aos argumentos
`chave_idempotencia` é opcional no schema; quando ausente, o servidor gera UUID automaticamente (ou usa header `Idempotency-Key` se válido). Tools `destructive`, `sensitive` ou `financial_write` SEMPRE exigem aprovação; tools `write` seguem a autonomia do agente. A aprovação MUST ser de uso único, expirar em 15 minutos e vincular key, agente/versão, tool/versão, recurso, chave e hash SHA-256 dos argumentos canônicos.

#### Scenario: aprovação necessária
- **WHEN** uma tool exige aprovação e o cliente não fornece decisão válida
- **THEN** a tool MUST criar uma solicitação e falhar com `APROVACAO_NECESSARIA`, `solicitacao_id`, ação, recurso, resumo redigido, expiração e correlation ID, sem mutação

#### Scenario: retomada aprovada
- **WHEN** o cliente repete a chamada com mesmos argumentos, mesma chave e `aprovacao_id` aprovado
- **THEN** a aprovação e a mutação DEVEM ser consumidas/confirmadas atomicamente

#### Scenario: argumentos alterados
- **WHEN** qualquer argumento, key, agente, tool, recurso ou chave de idempotência difere da solicitação
- **THEN** a aprovação MUST ser rejeitada sem mutação

#### Scenario: replay ou expiração
- **WHEN** a aprovação já foi consumida, expirou ou foi revogada
- **THEN** a operação MUST ser rejeitada sem nova mutação

#### Scenario: retry idempotente
- **WHEN** uma operação concluída é repetida com a mesma chave e argumentos
- **THEN** o resultado anterior MUST ser retornado sem duplicar efeitos

### Requirement: MUST — Seleção stateless do agente
O servidor MUST selecionar o agente por `X-MCP-Agent-ID`, usando `agente_padrao_id` da API key como fallback. A seleção MUST ser resolvida em cada requisição.

#### Scenario: agente válido
- **WHEN** o agente está publicado, ativo e visível ao titular
- **THEN** tools/list e tools/call DEVEM usar a interseção entre allowlist global, agente, modo de rollout e permissões atuais do titular

#### Scenario: agente ausente ou inválido
- **WHEN** nenhum agente válido é selecionado
- **THEN** tools/list MUST retornar catálogo vazio e tools/call MUST ser negado sem consultar o domínio

### Requirement: MUST — Rollout por modo e allowlist
`MCP_ENABLED`, `MCP_TOOLS_ENABLED` e `MCP_MODE` MUST ter defaults seguros e precedência sobre o catálogo. Uma tool só executa na interseção de allowlist global, agente, modo e permissão do titular.

#### Scenario: shadow
- **WHEN** `MCP_MODE=shadow`
- **THEN** initialize e listagens funcionam, mas tools/call retorna `SHADOW_ONLY`, registra intenção redigida e não consulta nem muta domínio

#### Scenario: somente leitura
- **WHEN** `MCP_MODE=read`
- **THEN** somente tools `read` executam; demais retornam `READ_ONLY_MODE`

#### Scenario: escrita aprovada
- **WHEN** `MCP_MODE=approved_write`
- **THEN** toda mutação exige aprovação válida

#### Scenario: escrita completa
- **WHEN** `MCP_MODE=full_write`
- **THEN** a autonomia do agente vale apenas para `write`; `sensitive`, `destructive` e `financial_write` continuam exigindo aprovação

#### Scenario: configuração desligada
- **WHEN** `MCP_ENABLED=false` ou `MCP_TOOLS_ENABLED` está vazio
- **THEN** respectivamente o endpoint fica indisponível ou nenhuma tool fica disponível

### Requirement: MUST — Upload e exportação
`crm_document_upload` MUST aceitar apenas PDF base64, MIME `application/pdf`, máximo 10 MB decodificados. `crm_backup_export` MUST ser exclusiva de EMPRESA e produzir recurso temporário com SQLite somente do tenant, sem tabelas/registros, anexos, mídia ou segredos de WhatsApp/Evolution, com `VACUUM` após sanitização, TTL de 15 minutos, limite de 100 MB e remoção após leitura única ou expiração.

#### Scenario: upload inválido
- **WHEN** o upload contém URL, caminho local, MIME diferente ou arquivo excedente
- **THEN** a tool MUST rejeitar antes de gravar arquivo

#### Scenario: exportação
- **WHEN** EMPRESA aprova uma exportação
- **THEN** a resposta MUST conter URI MCP temporária, tamanho e expiração, nunca caminho do servidor nem dados de WhatsApp

### Requirement: MUST — Limite e resposta de operação
O servidor MCP MUST aplicar rate limit por API key, separando leituras e escritas. Respostas de erro MUST NOT revelar stack traces, credenciais ou detalhes de outras empresas/PDVs.

#### Scenario: excede limite
- **WHEN** a chave excede o limite da janela
- **THEN** o servidor MUST responder 429 com `Retry-After` e não executar a tool

#### Scenario: erro inesperado
- **WHEN** ocorre um erro inesperado
- **THEN** o cliente MUST receber erro MCP genérico com correlation ID, enquanto o detalhe fica apenas no log interno redigido
