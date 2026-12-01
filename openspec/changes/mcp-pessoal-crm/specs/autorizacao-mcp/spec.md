## ADDED Requirements

### Requirement: MUST — Contexto único para sessão web e API key
Sessão web e API key MUST produzir o mesmo contexto de autorização. O contexto MUST conter titular, empresa, perfil, PDV, origem, correlation ID e, quando aplicável, API key e agente.

#### Scenario: sessão web
- **WHEN** uma rota existente obtém sessão por cookie
- **THEN** o contexto MUST manter o comportamento atual de perfil e PDV

#### Scenario: API key
- **WHEN** uma tool MCP autentica uma API key
- **THEN** o contexto MUST ter os mesmos campos e semântica da sessão do titular

### Requirement: MUST — Equivalência entre EMPRESA e ADMINISTRADOR
A conta da empresa e o funcionário com cargo `ADMINISTRADOR` DEVEM produzir perfil `EMPRESA` e possuir exatamente a mesma autoridade funcional sobre a empresa, inclusive no MCP. Nenhuma regra MUST restringir o funcionário administrador por PDV ou tratá-lo como GERENTE/COLABORADOR.

#### Scenario: mesma capability administrativa
- **WHEN** uma tool está autorizada para EMPRESA
- **THEN** ela MUST estar disponível tanto para a conta da empresa quanto para o funcionário ADMINISTRADOR ativo da mesma empresa

#### Scenario: escopo administrativo
- **WHEN** o funcionário ADMINISTRADOR acessa leads, relatórios, equipe, aprovação ou exportação
- **THEN** o escopo MUST ser a empresa inteira, sem filtro do PDV do funcionário

#### Scenario: auditoria distinta
- **WHEN** a conta da empresa e um ADMINISTRADOR executam a mesma operação
- **THEN** a autorização MUST ser equivalente, mas a auditoria MUST preservar o titular real de cada ação

### Requirement: MUST — Filtros de linha por perfil
Todo acesso a dados de leads e pendências MUST usar o filtro central por perfil, sem query alternativa no adapter MCP.

#### Scenario: COLABORADOR
- **WHEN** um COLABORADOR lista leads
- **THEN** o resultado MUST conter seus leads e transferências pendentes destino, nunca outros leads da empresa

#### Scenario: GERENTE
- **WHEN** um GERENTE lista leads
- **THEN** o resultado MUST conter somente leads de funcionários do seu PDV atual

#### Scenario: EMPRESA
- **WHEN** um EMPRESA lista leads
- **THEN** o resultado MUST conter todos os leads da empresa atual

#### Scenario: recurso fora do escopo
- **WHEN** uma tool solicita lead que não pertence ao escopo do titular
- **THEN** a operação MUST falhar como não encontrado ou sem permissão sem revelar existência do recurso

### Requirement: MUST — Reuso das regras de permissão existentes
Tools MCP MUST reutilizar as regras canônicas de perfil, gestão de PDV, aprovação, metas e equipe. Novas tools NÃO DEVEM reimplementar decisões de autorização por perfil.

#### Scenario: aprovar lead
- **WHEN** um COLABORADOR ou GERENTE chama a tool de aprovação
- **THEN** a operação MUST ser negada pelas regras existentes

#### Scenario: financeiro
- **WHEN** um perfil não autorizado chama a tool de recebimentos
- **THEN** a operação MUST ser negada pelas regras existentes

### Requirement: MUST — Módulos de domínio compartilhados
Rotas HTTP e tools MCP MUST chamar a mesma interface de domínio para cada capability. O adapter MCP MUST NOT acessar Prisma diretamente.

#### Scenario: mover lead por HTTP
- **WHEN** uma rota web move um lead
- **THEN** ela MUST chamar a operação de domínio compartilhada

#### Scenario: mover lead por MCP
- **WHEN** uma tool MCP move um lead
- **THEN** ela MUST chamar a mesma operação de domínio compartilhada

#### Scenario: correção de regra
- **WHEN** uma regra de escopo for corrigida na operação compartilhada
- **THEN** a correção MUST valer para HTTP e MCP sem cópia da regra

### Requirement: MUST — Transações e efeitos colaterais
Operações multi-tabela MUST usar transação. O core MUST declarar e executar efeitos colaterais por contexto, separando domínio CRM de automações WhatsApp.

#### Scenario: transferência aceita
- **WHEN** uma transferência de lead é aceita
- **THEN** lead e transferência MUST ser atualizados atomicamente

#### Scenario: geração de parcelas
- **WHEN** um plano de parcelas é gerado
- **THEN** ajustes e criações DEVEM ocorrer em transação e invalidação do cache deve acontecer após sucesso

#### Scenario: contexto MCP
- **WHEN** uma operação MCP ocorre
- **THEN** efeitos de outbound WhatsApp NÃO DEVEM ser executados

### Requirement: MUST — Validação na fronteira
Toda entrada de tool MCP MUST ser validada por schema Zod na fronteira e convertida em tipo interno. Erros de validação DEVEM ser retornados sem stack trace.

#### Scenario: payload inválido
- **WHEN** uma tool recebe payload inválido
- **THEN** a resposta MUST indicar o campo inválido e a operação MUST ser abortada

#### Scenario: valor monetário
- **WHEN** uma tool financeira recebe valor
- **THEN** o valor MUST ser validado como número finito e convertido com a regra canônica do domínio, sem parse ambíguo
