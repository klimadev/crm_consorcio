## Why

O CRM já possui uma API HTTP rica, mas ela está desenhada para uma sessão web por cookie e não oferece uma interface programática segura para agentes de IA. Um operador que integra Claude, Cursor, OpenAI ou outro cliente MCP precisa de credencial pessoal, revogável, que represente exatamente a visibilidade e as responsabilidades do titular — nunca mais privilégios — e que não exponha WhatsApp.

A implementação também precisa sobreviver à evolução da codebase. Criar tools MCP que copiem queries e regras das rotas produziria duas implementações divergentes de autorização. A solução deve consolidar o domínio em uma interface única, reutilizada pelas rotas HTTP e pelos adapters MCP, e oferecer uma tela dev-friendly para configurar perfis de agentes reconhecidos no mercado.

## What Changes

- **API key pessoal e revogável**: credencial de alta entropia vinculada ao titular (`FUNCIONARIO` ou `CONTA_EMPRESA`), com segredo guardado de forma irreversível, expiração opcional, revogação imediata e revalidação do perfil/PDV a cada requisição.
- **MCP no mesmo processo Next.js**: endpoint Streamable HTTP stateless em `/api/mcp`, autenticado por `Authorization: Bearer`, executado pela mesma unidade systemd e pelo mesmo banco SQLite.
- **Núcleo de domínio compartilhado**: módulos profundos de CRM passam a concentrar escopo, validação, auditoria e transações; rotas HTTP e tools MCP tornam-se adapters do mesmo contrato.
- **Controle total compatível com o titular**: tools para leads, funil, produtos do lead, parcelas, financeiro, pendências, metas, equipe, PDVs, produtos, resumo, relatórios, upload e exportação, respeitando as permissões atuais por perfil.
- **WhatsApp fora do escopo**: nenhuma tool de MCP lista, lê, envia, agenda, configura ou audita dados de WhatsApp. Movimento de lead via MCP também não pode acionar automações outbound de WhatsApp.
- **Perfis de agentes executáveis**: o CRM armazena nome, descrição, instruções, modelo recomendado, tools permitidas, modo de ativação e estado; MCP expõe esses perfis como prompts/resources e permite que o agente externo os use.
- **Catálogo inicial de agentes**: presets inspirados nos padrões oficiais de Claude Code, OpenAI Agents, Copilot Studio, CrewAI e LangGraph, sem imitar marcas ou prometer produtos de terceiros.
- **Tela de configuração**: catálogo pesquisável, editor de instruções, seleção de tools, autonomia por classe de ação, teste, publicação, histórico e gestão de API keys em uma página MVVM.
- **Auditoria e proteção**: eventos de tool, agente, chave, recurso, resultado e decisão de autorização; rate limit por chave; payload/segredos nunca gravados em log.
- **Equivalência administrativa**: conta da empresa e funcionário `ADMINISTRADOR` têm as mesmas capacidades, mantendo apenas identidades distintas para auditoria e ownership.
- **Qualidade verificável**: TDD por fatia vertical, testes de paridade HTTP/MCP e autorização, protocolo, browser e restauração; agentes auxiliares não fazem deploy nem mutam produção.
- **Produção protegida**: staging isolado por diretório, serviço, porta e banco; backups consistentes recorrentes e obrigatórios antes de migrações, com restore testado e rollback por flag/release.

## Capabilities

### New Capabilities

- `api-key-pessoal`: credenciais pessoais, hash/pepper, revogação, expiração e revalidação do titular.
- `mcp-pessoal-crm`: protocolo MCP, autenticação, transporte, allowlist de tools e execução com escopo do titular.
- `agentes-crm`: perfis, presets, instruções, tools permitidas, versões publicadas e configuração pelo usuário.
- `autorizacao-mcp`: resolução única de autorização para sessão web e API key, sem escalonamento entre perfis ou PDVs.
- `auditoria-mcp`: trilha de chamadas, mutações, agentes, decisões de autorização e observabilidade segura.
- `validacao-mcp`: estratégia automática, TDD, paridade, protocolo, browser e evidências de aceite.
- `producao-mcp`: isolamento de staging, backups consistentes, restore drills, migração e rollout seguros.

### Modified Capabilities

- `crm-domain-core`: extrai e consolida as regras compartilhadas de leads, parcelas, metas, equipe e relatórios sem alterar o comportamento observável da aplicação web.
- `lead-stage-movement`: separa efeitos de domínio do disparo de automações WhatsApp, permitindo operação MCP sem outbound.

## Impact

- **Prisma**: novos modelos de API key, agente, permissão/versionamento e auditoria MCP; migração preservadora.
- **Backend**: novo endpoint MCP, camada de autenticação por API key, núcleo de domínio compartilhado e adapters de tools.
- **Frontend**: novo módulo de agentes, catálogo, editor, gestão de chaves, teste e auditoria; integração à navegação/sidebar.
- **Infraestrutura**: dependência oficial do MCP SDK, configuração de URL pública/origin, pepper da API key e rollout gradual.
- **Segurança**: correções preconditionais para `GERENTE` sem PDV, guard duplicado de pendências e escopo duplicado ao mover lead.
- **WhatsApp**: permanece isolado e sem tool MCP; movimento MCP precisa de uma política explícita de execução sem automações outbound.
