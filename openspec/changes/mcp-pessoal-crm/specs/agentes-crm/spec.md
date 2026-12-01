## ADDED Requirements

### Requirement: MUST — Perfis de agentes executáveis
O CRM MUST permitir criar, editar, ativar, desativar, testar e publicar perfis de agentes. Cada perfil MUST conter nome, descrição, instruções, modelo recomendado, tools permitidas, política de autonomia e modo de ativação.

#### Scenario: criar perfil
- **WHEN** o titular cria um agente
- **THEN** o perfil MUST ser salvo em rascunho e MUST NOT ser publicado implicitamente

#### Scenario: publicar perfil
- **WHEN** o titular publica uma versão válida
- **THEN** o sistema MUST criar uma versão imutável e disponibilizá-la via MCP

#### Scenario: editar publicado
- **WHEN** um perfil publicado é editado
- **THEN** a versão publicada MUST permanecer inalterada e as alterações MUST ficar em novo rascunho

### Requirement: MUST — Configuração alinhada ao mercado
Os presets MUST seguir o padrão convergente de agentes oficiais: nome, descrição curta, instruções/system prompt, modelo, tools e modo de ativação. Presets MUST ser apresentados como perfis operacionais do CRM, sem alegar vínculo ou compatibilidade oficial com o produto de terceiros.

#### Scenario: catálogo inicial
- **WHEN** o usuário abre a tela de agentes
- **THEN** a UI MUST oferecer presets de exploração, planejamento, análise de leads, qualificacao, follow-up comercial, análise financeira e gestão de equipe

#### Scenario:preset UX/UI
- **WHEN** o usuário instala um preset de pesquisa de UX/UI ou de tendências de componentes
- **THEN** a UI MUST identificar que o preset requer conectores de pesquisa e MUST explicar quais capacidades adicionais o cliente MCP precisa habilitar

### Requirement: MUST — Subconjunto de tools permitidas
Cada perfil MUST limitar-se a um subconjunto da allowlist global MCP. Tools de WhatsApp NÃO DEVEM existir no catálogo nem poder ser adicionadas por URL, nome ou configuração arbitrária.

#### Scenario: adicionar tool
- **WHEN** o titular seleciona uma tool permitida
- **THEN** o perfil MUST armazenar sua identidade e versão de contrato

#### Scenario: tool removida do sistema
- **WHEN** uma tool referenciada deixa de existir ou muda de versão incompatível
- **THEN** o perfil MUST ser marcado como incompatível e MUST NOT executar essa tool

### Requirement: MUST — Autonomia e aprovação por classe de ação
O perfil MUST declarar autonomia por categoria única: `read`, `write`, `sensitive`, `destructive` ou `financial_write`. Leitura é autônoma; escrita comum aceita autonomia ou aprovação e usa aprovação por padrão; `sensitive`, `destructive` e `financial_write` SEMPRE exigem aprovação, inclusive no rollout `full_write`.

#### Scenario: leitura
- **WHEN** o agente chama tool de leitura em modo AUTONOMA
- **THEN** a operação MUST executar se o titular puder executá-la

#### Scenario: escrita que exige aprovação
- **WHEN** o agente chama tool `write` com autonomia `APROVAR` ou o rollout está em `approved_write`, sem aprovação válida
- **THEN** o servidor MUST exigir aprovação antes da mutação

#### Scenario: escrita autônoma permitida
- **WHEN** o agente chama tool `write` com autonomia `AUTONOMA` no rollout `full_write`
- **THEN** a operação MUST executar sem aprovação adicional se o titular tiver permissão

#### Scenario: operação destrutiva
- **WHEN** o agente tenta uma tool destrutiva
- **THEN** a operação MUST exigir aprovação específica mesmo que outras escritas estejam aprovadas

### Requirement: MUST — Visibilidade e propriedade dos perfis
Cada agente MUST pertencer a uma empresa e a um criador e declarar `visibilidade: PESSOAL | EMPRESA`. PESSOAL é privado do criador. EMPRESA pode ser lido/executado por usuários da mesma empresa e editado/publicado por EMPRESA ou pelo criador. A execução compartilhada NUNCA usa as permissões do criador.

#### Scenario: perfil pessoal
- **WHEN** outro titular tenta ler ou editar um agente PESSOAL
- **THEN** o sistema MUST negar acesso sem revelar instruções

#### Scenario: perfil compartilhado
- **WHEN** um titular executa agente EMPRESA
- **THEN** as tools DEVEM ser limitadas pela interseção do perfil com as permissões atuais desse titular

#### Scenario: edição compartilhada
- **WHEN** GERENTE ou COLABORADOR que não criou o agente tenta editá-lo
- **THEN** a edição MUST ser negada

### Requirement: MUST — Exposição e seleção de perfis via MCP
O MCP MUST expor perfis ativos como prompts/resources conforme visibilidade. Cada requisição MUST selecionar agente por `X-MCP-Agent-ID`, com fallback para `agente_padrao_id` da API key.

#### Scenario: listar perfis
- **WHEN** o cliente lista prompts MCP
- **THEN** a resposta MUST conter os perfis PESSOAL do titular e EMPRESA da mesma empresa, nunca perfis de outra empresa

#### Scenario: obter perfil
- **WHEN** o cliente solicita um perfil permitido
- **THEN** o MCP MUST retornar instruções, tools permitidas e política de autonomia da versão publicada

#### Scenario: perfil incompatível
- **WHEN** o titular perdeu permissão para uma tool do perfil
- **THEN** a tool MUST ser negada; a permissão de outro titular MUST NOT ser usada

#### Scenario: requisição sem agente válido
- **WHEN** não há header nem agente padrão válido
- **THEN** tools/list MUST ser vazio e tools/call MUST ser negado

### Requirement: MUST — Teste manual e histórico
O teste MUST ser um plano manual de tool e argumentos, sem executar LLM no CRM. Leituras podem executar; escritas DEVEM usar transação revertida e não podem produzir arquivo, exportação, cache invalidation ou efeito externo.

#### Scenario: preview de teste
- **WHEN** o titular testa um perfil
- **THEN** a UI MUST mostrar tools chamadas, decisões de aprovação, resultado e correlation ID

#### Scenario: teste destrutivo
- **WHEN** o teste inclui operação destrutiva
- **THEN** a UI MUST exigir confirmação explícita e executar somente dry-run

#### Scenario: execução real
- **WHEN** o titular escolhe executar de verdade
- **THEN** a operação MUST sair do dry-run e seguir o fluxo normal de aprovação e idempotência

#### Scenario: histórico
- **WHEN** o titular abre o histórico
- **THEN** a UI MUST listar agente, tool, recurso, resultado, decisão e data, sem segredo ou payload sensível
