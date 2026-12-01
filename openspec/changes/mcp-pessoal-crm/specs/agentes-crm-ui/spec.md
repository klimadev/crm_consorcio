## ADDED Requirements

### Requirement: MUST — Página única de configuração
O sistema MUST oferecer uma tela única de configuração de agentes com catálogo, editor, tools, autonomia, API keys, teste, publicação e histórico.

#### Scenario: abrir configuração
- **WHEN** o titular abre a página de agentes
- **THEN** a página MUST apresentar o catálogo e permitir navegar entre agentes, API keys e histórico sem sair do módulo

### Requirement: MUST — Catálogo pesquisável e acessível
O catálogo MUST oferecer busca e filtros por categoria, estado e origem do preset. Cada agente MUST mostrar nome, descrição, status, tools e última publicação usando texto e ícone, nunca somente cor.

#### Scenario: filtro sem resultado
- **WHEN** nenhum agente corresponde aos filtros
- **THEN** a UI MUST mostrar empty state diferente do estado sem agentes e oferecer ação para limpar filtros

#### Scenario: navegação por teclado
- **WHEN** o usuário navega por teclado no catálogo
- **THEN** filtros, tabela, ações e disclosures DEVEM ser focáveis e operáveis por teclado

### Requirement: MUST — Editor de instruções
O editor MUST usar textarea rotulada com descrição, contador e estado de erro. Instruções avançadas DEVEM ficar em progressive disclosure.

#### Scenario: salvar rascunho
- **WHEN** o titular salva as instruções
- **THEN** a UI MUST salvar sem publicar e informar o estado de rascunho

#### Scenario: publicar
- **WHEN** o titular publica
- **THEN** a UI MUST pedir confirmação e registrar versão imutável

### Requirement: MUST — Seleção de tools e autonomia
A UI MUST exibir tools agrupadas por domínio e apresentar as categorias `read`, `write`, `sensitive`, `destructive` e `financial_write`. Autonomia MUST ser apresentada por categoria, com defaults seguros e aprovação obrigatória nas três últimas.

#### Scenario: tentar incluir WhatsApp
- **WHEN** o usuário procura ou tenta adicionar uma tool de WhatsApp
- **THEN** a UI MUST informar que WhatsApp não está disponível no MCP

#### Scenario: elevar destrutiva
- **WHEN** o usuário tenta elevar uma tool destrutiva para autônoma
- **THEN** a UI MUST manter a exigência de aprovação

### Requirement: MUST — Gestão de API key na mesma tela
A seção de API keys MUST mostrar apenas prefixo e estado, permitir criação, revelação única, cópia, revogação e rotação, e pedir confirmação para revogação.

#### Scenario: exibir segredo
- **WHEN** uma key é criada
- **THEN** a UI MUST apresentar o segredo em dialog focável, permitir cópia e instruir o usuário a armazená-la com segurança

#### Scenario: revogar
- **WHEN** o usuário revoga uma key
- **THEN** a UI MUST usar dialog de confirmação e atualizar a lista

### Requirement: MUST — Estados operacionais
A UI MUST diferenciar carregando, vazio, filtro sem resultado, erro recuperável, sucesso e operação destrutiva pendente de confirmação.

#### Scenario: carregamento inicial
- **WHEN** os dados iniciais estão carregando
- **THEN** a UI MUST usar skeletons e não deve bloquear a navegação do módulo

#### Scenario: erro de conexão MCP
- **WHEN** o teste do agente falha
- **THEN** a UI MUST mostrar mensagem amigável, categoria do erro e correlation ID quando disponível

### Requirement: MUST — Acessibilidade e responsividade
A tela MUST seguir WAI-ARIA para dialogs, comboboxes e disclosures; deve ter labels visíveis, foco gerenciado, retorno do foco ao invocador e layout utilizável em viewport móvel.

#### Scenario: abrir dialog
- **WHEN** um dialog é aberto
- **THEN** o foco MUST entrar no dialog e ao fechar MUST retornar ao elemento invocador

#### Scenario: viewport móvel
- **WHEN** a tela é aberta em viewport móvel
- **THEN** tabela, filtros e ações MUST se reorganizar sem truncamento crítico nem scroll horizontal da página
