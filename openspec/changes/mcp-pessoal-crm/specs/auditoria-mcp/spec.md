## ADDED Requirements

### Requirement: MUST — Auditoria de operações MCP
Toda execução de tool MCP MUST gerar auditoria persistida com API key, titular, empresa, perfil, PDV, agente, tool, método, recurso, correlation ID, decisão de autorização, resultado, duração e timestamps.

#### Scenario: leitura
- **WHEN** uma tool de leitura é executada
- **THEN** a auditoria MUST registrar início e resultado mesmo sem mutação de domínio

#### Scenario: mutação
- **WHEN** uma tool de escrita é executada
- **THEN** a auditoria MUST registrar o recurso afetado e o resultado da operação

#### Scenario: operação negada
- **WHEN** uma tool é negada por credencial, perfil, tool não permitida ou ausência de aprovação
- **THEN** a auditoria MUST registrar a negação com motivo categórico

### Requirement: MUST — Atomicidade e retenção da auditoria
Em mutações, a finalização da auditoria MUST participar da mesma transação da mutação. Se o registro final falhar, a mutação MUST falhar. Eventos MUST ser retidos por 365 dias e removidos diariamente em lotes de 1.000 registros.

#### Scenario: falha ao auditar mutação
- **WHEN** a mutação foi preparada mas a auditoria final não pode ser persistida
- **THEN** toda a transação MUST ser revertida

#### Scenario: retenção expirada
- **WHEN** a limpeza diária encontra eventos com mais de 365 dias
- **THEN** os eventos DEVEM ser removidos em lotes sem afetar eventos recentes

### Requirement: MUST — Redação de dados sensíveis
Auditoria e logs MCP MUST NOT conter bearer token, segredo de API key, hash completo,pepper, body bruto, prompt completo, telefone, documento, observação de cobrança ou resposta integral sem necessidade.

#### Scenario: erro de autenticação
- **WHEN** o log registra falha de autenticação
- **THEN** o valor apresentado no header Authorization MUST estar redigido

#### Scenario: tool de lead
- **WHEN** a tool altera um lead
- **THEN** a auditoria MUST identificar lead e campos relevantes, mas não deve copiar observações ou documento do titular

### Requirement: MUST — Histórico filtrável
O titular MUST poder consultar o próprio histórico MCP. EMPRESA MUST poder consultar o histórico da empresa conforme regra administrativa; GERENTE e COLABORADOR NÃO DEVEM ver eventos de titulares fora de seu escopo.

#### Scenario: histórico pessoal
- **WHEN** o titular abre o histórico
- **THEN** a API MUST retornar apenas eventos de titular, agentes e empresa compatíveis com sua autorização

#### Scenario: filtro por agente e tool
- **WHEN** o titular filtra por agente, tool, resultado ou período
- **THEN** a API MUST aplicar filtros e paginação sem ampliar o escopo

### Requirement: MUST — Rate limit persistido
O sistema MUST aplicar limite por API key e classe de efeito, com contador persistido em SQLite.

#### Scenario: leituras
- **WHEN** a key excede o limite de leituras da janela
- **THEN** a API MUST responder 429 com `Retry-After`

#### Scenario: escritas
- **WHEN** a key excede o limite de escritas da janela
- **THEN** a API MUST responder 429 com `Retry-After`

#### Scenario: janelas separadas
- **WHEN** uma key consome o limite de escrita
- **THEN** o limite de leitura MUST permanecer disponível segundo a própria cota

### Requirement: MUST — Observabilidade operacional
O servidor MUST registrar métricas agregadas de latência, sucesso, erro, negação e 429 por tool, sem identificadores pessoais em log de aplicação.

#### Scenario: health check
- **WHEN** o health check da aplicação é consultado
- **THEN** a resposta MUST indicar prontidão do banco e do estado do MCP sem revelar secrets ou detalhes de tenants

#### Scenario: correlação
- **WHEN** uma tool falha
- **THEN** o erro MCP MUST conter correlation ID e o log interno MUST conter o mesmo correlation ID
