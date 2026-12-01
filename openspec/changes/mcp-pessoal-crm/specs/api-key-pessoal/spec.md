## ADDED Requirements

### Requirement: MUST — API key pessoal vinculada ao titular
O sistema MUST permitir que um usuário autenticado crie API keys pessoais vinculadas ao próprio titular. Cada key MUST pertencer a exatamente uma empresa e a um titular do tipo `FUNCIONARIO` ou `CONTA_EMPRESA`. Um funcionário com cargo `ADMINISTRADOR` continua pertencendo a `FUNCIONARIO` e deriva perfil `EMPRESA`; `CONTA_EMPRESA` representa somente o login da própria empresa.

#### Scenario: funcionário cria key
- **WHEN** um GERENTE ou COLABORADOR autenticado cria uma API key
- **THEN** a key MUST ser vinculada ao ID desse funcionário e à empresa dele

#### Scenario: empresa cria key
- **WHEN** a própria conta da empresa cria uma API key
- **THEN** a key MUST ser vinculada ao titular `CONTA_EMPRESA` e à empresa atual

#### Scenario: administrador cria key
- **WHEN** um funcionário ADMINISTRADOR ativo cria uma API key
- **THEN** a key MUST ser vinculada ao titular `FUNCIONARIO`, derivar perfil EMPRESA e ter as mesmas capacidades da key da conta da empresa

#### Scenario: titular diferente
- **WHEN** um usuário tenta criar ou modificar key vinculada a outro titular
- **THEN** a API MUST responder 403

### Requirement: MUST — Segredo exibido uma única vez
O segredo da API key MUST ter alta entropia e ser retornado em claro somente na resposta de criação. O banco MUST armazenar apenas prefixo público e HMAC-SHA-256 do segredo com pepper de servidor.

#### Scenario: criação
- **WHEN** uma API key é criada
- **THEN** a resposta MUST conter o segredo completo uma única vez e o sistema MUST persistir somente prefixo e hash

#### Scenario: listagem
- **WHEN** o titular lista suas API keys
- **THEN** a resposta MUST conter identificador, nome, prefixo, estado, datas e último uso, mas nunca o segredo ou hash completo

#### Scenario: pepper ausente em produção
- **WHEN** o servidor inicia em produção sem pepper seguro configurado
- **THEN** a criação e validação de API keys MUST ser desabilitada com falha explícita, sem fallback inseguro

### Requirement: MUST — Revogação e expiração imediatas
API keys DEVEM poder ser revogadas e possuir expiração opcional. A validação MUST consultar o estado persistido antes de autorizar qualquer operação.

#### Scenario: key revogada
- **WHEN** uma key revogada é usada
- **THEN** a API MUST responder 401 e nenhuma tool MUST executar

#### Scenario: key expirada
- **WHEN** `expires_at` está no passado
- **THEN** a API MUST responder 401 e nenhuma tool MUST executar

#### Scenario: revogação
- **WHEN** o titular revoga uma própria key
- **THEN** a key MUST ficar revogada e o autenticador MUST rejeitá-la em todas as requisições seguintes

### Requirement: MUST — Revalidação do titular e do cargo
A API key MUST resolver o perfil e o PDV atuais do titular em cada requisição. Cargo, PDV, empresa, estado ativo ou perfil podem ter mudado desde a emissão.

#### Scenario: funcionário inativado
- **WHEN** o funcionário titular é inativado
- **THEN** a key MUST deixar de autorizar imediatamente

#### Scenario: cargo alterado
- **WHEN** o cargo do titular muda
- **THEN** a key MUST usar o novo perfil e as permissões do novo cargo

#### Scenario: PDV alterado
- **WHEN** o PDV do titular muda
- **THEN** a key MUST usar o novo PDV e não manter o anterior

#### Scenario: gerente sem PDV
- **WHEN** o titular efetivo é GERENTE e não possui PDV
- **THEN** a API MUST falhar fechada, sem fallback para escopo de empresa

### Requirement: MUST — Gestão de API keys pela UI
O titular MUST poder listar, nomear, criar, revogar e rotacionar somente suas próprias API keys. EMPRESA MUST poder listar metadados e revogar keys de funcionários da própria empresa, mas MUST NOT criar/rotacionar em nome deles nem obter segredos. GERENTE e COLABORADOR NÃO DEVEM gerenciar keys de terceiros.

#### Scenario: segredo criado
- **WHEN** uma key é criada pela UI
- **THEN** a UI MUST mostrar o segredo uma única vez e oferecer confirmação de cópia antes de descartá-lo

#### Scenario: rotação
- **WHEN** o titular rotaciona uma key
- **THEN** o sistema MUST criar novo ID e segredo e revogar atomicamente a key antiga, sem janela de sobreposição

#### Scenario: gestão administrativa
- **WHEN** EMPRESA tenta criar ou rotacionar key de funcionário
- **THEN** a API MUST responder 403; listar metadados e revogar permanecem permitidos

#### Scenario: revogação
- **WHEN** o titular ou EMPRESA autorizado revoga uma key
- **THEN** a UI MUST pedir confirmação e a key MUST ser rejeitada na requisição seguinte

#### Scenario: criação sem sessão
- **WHEN** a API de gestão de keys é chamada sem sessão web válida
- **THEN** a API MUST responder 401
