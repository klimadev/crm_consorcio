## ADDED Requirements

### Requirement: MUST — TDD por fatia vertical e seams públicas
Cada capability MUST ser implementada em ciclos red-green-refactor pequenos. Os testes MUST usar as seams públicas `executar(contexto, entrada)`, contratos HTTP existentes, protocolo MCP e superfície real do browser; MUST NOT testar detalhes internos nem usar o banco como atalho para provar comportamento observável.

#### Scenario: nova tool
- **WHEN** uma tool é implementada
- **THEN** primeiro MUST existir um teste que falha pela capability ausente e somente depois a implementação mínima que o torna verde

#### Scenario: refatoração de domínio
- **WHEN** uma rota HTTP é migrada para o núcleo compartilhado
- **THEN** os testes do contrato HTTP existente MUST permanecer válidos antes e depois da mudança

### Requirement: MUST — Matriz obrigatória de identidades e tenants
Os testes de autorização MUST usar pelo menos duas empresas, dois PDVs e as identidades `CONTA_EMPRESA`, `FUNCIONARIO ADMINISTRADOR`, `GERENTE` e `COLABORADOR`, incluindo GERENTE sem PDV e funcionário inativo.

#### Scenario: equivalência administrativa
- **WHEN** a mesma operação é executada pela conta da empresa e por um ADMINISTRADOR da mesma empresa
- **THEN** o resultado autorizado e o escopo MUST ser equivalentes, preservando titulares distintos na auditoria

#### Scenario: isolamento
- **WHEN** uma key tenta acessar recurso de outra empresa ou PDV fora do escopo
- **THEN** a operação MUST falhar sem revelar dados ou existência do recurso

#### Scenario: mudança de cargo ou PDV
- **WHEN** o titular muda de cargo, PDV ou estado ativo após emitir a key
- **THEN** a requisição seguinte MUST refletir o novo estado sem reusar snapshot antigo

### Requirement: MUST — Paridade e cobertura da allowlist
As 54 tools da matriz D4 MUST ter teste de contrato, categoria, autorização e escopo. Operações extraídas MUST ter testes de paridade entre HTTP e MCP.

#### Scenario: catálogo
- **WHEN** o catálogo é comparado à matriz D4
- **THEN** MUST NOT existir tool ausente, duplicada, sem categoria ou fora da allowlist

#### Scenario: paridade HTTP/MCP
- **WHEN** HTTP e MCP executam a mesma operação com o mesmo titular e argumentos
- **THEN** o resultado de domínio e os efeitos MUST ser equivalentes, exceto diferenças explicitamente especificadas para WhatsApp e transporte

#### Scenario: ausência de WhatsApp
- **WHEN** o catálogo e a allowlist são avaliados estaticamente e em runtime
- **THEN** nenhuma tool de WhatsApp MUST existir e nenhuma chamada MCP MUST chamar Evolution ou produzir outbound

### Requirement: MUST — Protocolo, aprovação e idempotência
Testes automatizados MUST cobrir initialize, prompts/resources, tools/list, tools/call, payloads malformados, autenticação, Host/Origin, limites, aprovação e idempotência.

#### Scenario: aprovação adulterada
- **WHEN** argumentos, key, agente, tool, recurso ou chave de idempotência mudam após aprovação
- **THEN** a mutação MUST ser rejeitada

#### Scenario: replay concorrente
- **WHEN** duas chamadas tentam consumir a mesma aprovação ou chave de idempotência
- **THEN** somente uma mutação MUST ser confirmada e a auditoria MUST permanecer consistente

#### Scenario: revogação e limite
- **WHEN** uma key é revogada ou excede a cota
- **THEN** nenhuma tool de domínio MUST executar e a resposta MUST seguir o contrato 401/429

### Requirement: MUST — Browser e efeitos externos
A interface MUST ser verificada no browser real em desktop e viewport móvel, incluindo teclado, foco, dialogs, estados vazios/erro e exposição única do segredo. Testes de escrita MUST comprovar ausência de efeitos externos.

#### Scenario: dry-run
- **WHEN** o usuário testa uma mutação no painel
- **THEN** nenhuma linha MUST ser confirmada, arquivo criado, cache invalidado ou serviço externo chamado

#### Scenario: UI de keys
- **WHEN** uma key é criada, copiada, revogada ou rotacionada
- **THEN** o fluxo MUST ser validado no browser sem revelar segredo após a resposta inicial

### Requirement: MUST — Delegação com propriedade de integração
Scouts MUST ser read-only e usar codegraph para blast radius. Agentes de implementação MUST receber fatias verticais independentes; o agente principal MUST integrar, executar os gates finais e responder pelas evidências. Reviewer/security-reviewer MUST revisar autorização, aprovação, exportação, migração e efeitos de WhatsApp. Nenhum agente auxiliar MUST fazer deploy, restart, migração ou escrita em produção.

#### Scenario: fatia concluída por agente
- **WHEN** um agente auxiliar entrega uma fatia
- **THEN** ele MUST informar arquivos, comportamento e testes executados, e o agente principal MUST verificar a integração antes do aceite

#### Scenario: inconsistência encontrada
- **WHEN** reviewer encontra bloqueio
- **THEN** a fatia MUST permanecer não aprovada até correção e nova verificação focada

### Requirement: MUST — Evidências e proibição de testes destrutivos em produção
Cada fase MUST registrar comandos, resultados, arquivos afetados e limites da verificação. Testes unitários, integração, migração, restore e escritas MCP MUST ocorrer somente em banco isolado. Produção aceita somente health checks e smoke read-only; mutações sintéticas exigem tenant canário e aprovação explícita.

#### Scenario: gate final
- **WHEN** uma fase é candidata a deploy
- **THEN** MUST constar `pnpm run lint:fast`, testes focados das mudanças e callers, build em staging, testes MCP/browser aplicáveis e evidência de backup quando houver migração

#### Scenario: produção real
- **WHEN** o smoke pós-deploy é executado
- **THEN** ele MUST NOT criar, alterar, excluir, exportar ou aprovar dados de tenants reais
