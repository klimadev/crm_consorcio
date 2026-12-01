## 0. Proteção do ambiente antes de código

- [x] 0.1 Criar staging em diretório de release próprio, com serviço, porta 3334, `.next`, `DATABASE_URL`, uploads e temporários separados; staging nunca aponta para produção
- [x] 0.2 Desabilitar jobs, webhooks, Evolution e credenciais externas reais em staging; validar isolamento na inicialização
- [x] 0.3 Implementar snapshot diário por `VACUUM INTO`, SHA-256, `PRAGMA integrity_check`, permissões restritas, retenção 14/8/12 e cópia externa criptografada com alerta
  - Decisão de 2026-11-26: rotina local e hardening externos concluídos. Usuário aceitou manter tudo no mesmo disco e o risco de perda do servidor inteiro; backup local restaurável libera migração e storage externo/GPG é opcional.
- [x] 0.4 Executar restore drill em staging e registrar evidência; repetir restore da mesma base antes de toda migração de produção
- [x] 0.5 Documentar runbook de migração, rollback por release/flag e restauração manual aprovada; agentes auxiliares não executam operações de produção

## 1. Fundação de segurança e arquitetura

- [x] 1.0 Corrigir `whereLeadsPorPerfil` e `wherePendenciasPorPerfil` para que `GERENTE` sem `id_pdv` falhe fechado (escopo vazio/403), sem fallback de empresa
- [x] 1.1 Unificar o guard duplicado de `src/app/api/pendencias/permissoes.ts` no guard canônico
- [x] 1.2 Centralizar o filtro de movimento de lead para reutilizar a semântica de `whereLeadsPorPerfil`
- [x] 1.3 Canonizar transferências: COLABORADOR cria/cancela como origem e responde como destino no próprio PDV; EMPRESA/GERENTE usam redistribuição
- [x] 1.4 Definir e testar o contrato `ContextoOperacao` e `ResultadoOperacao`; implementar a matriz fechada do design D4 e `CategoriaEfeito` por tool
- [x] 1.5 Adicionar testes de regressão para escopo de leads, pendências, movimentação e transferência por EMPRESA/GERENTE/COLABORADOR
- [x] 1.6 Provar paridade entre `CONTA_EMPRESA` e `FUNCIONARIO ADMINISTRADOR` em toda capability EMPRESA, sem filtro de PDV e com auditoria do titular real

## 2. Núcleo de domínio compartilhado

- [x] 2.0 Extrair operações de lead (listar, obter, criar, atualizar, mover, aprovar, excluir, transferir, redistribuir, produtos do lead) para módulo de servidor com escopo, Zod e auditoria injetáveis
- [x] 2.1 Extrair operações de parcelas (listar, gerar, atualizar, pagar, cancelar, reabrir, excluir), preservando transações e invalidação de cache
- [x] 2.2 Extrair operações de pendências, metas, equipe, PDVs, catálogo de produtos, resumo, recebimentos e estágios
- [x] 2.3 Migrar as rotas HTTP existentes para os adapters do núcleo, uma capability por vez, sem alterar contratos públicos
- [x] 2.4 Separar a transição de estágio: contexto web mantém comportamento; MCP cancela internamente apenas agendamentos incompatíveis do próprio lead, sem outbound, e reverte tudo se a proteção falhar
- [x] 2.5 Garantir que adapters MCP nunca importem Prisma diretamente

## 3. Schema Prisma e migração

- [x] 3.1 Modelar `ChaveApi` com titular `FUNCIONARIO` ou `CONTA_EMPRESA`, empresa, `agente_padrao_id`, prefixo, hash HMAC, nome, estado, expiração, último uso e timestamps
- [x] 3.2 Modelar `Agente` e `AgenteVersao` com criador, `visibilidade`, instruções, modelo recomendado, tools permitidas, autonomia, modo, estado e snapshot imutável
- [x] 3.3 Modelar `AuditoriaMcp`, `SolicitacaoAprovacao` (hash dos argumentos, expiração, consumo único), idempotência e rate limit com índices e retenção de 365 dias
- [x] 3.4 Criar migração preservadora, rollback documentado e teste contra banco de cópia antes de produção

## 4. API key e contexto de autorização

- [x] 4.0 Implementar geração de segredo de alta entropia, prefixo público e HMAC-SHA-256 com pepper de servidor
- [x] 4.1 Implementar resolução de API key que revalida titular ativo, empresa, cargo, perfil e PDV em cada requisição
- [x] 4.2 Integrar sessão web e API key ao mesmo contrato de contexto sem alterar semântica da sessão atual
- [x] 4.3 Implementar gestão de keys: criar/rotacionar apenas para si; EMPRESA lista/revoga funcionários sem acesso a segredos; rotação cria novo ID e revoga a antiga atomicamente
- [x] 4.4 Implementar 401/403 padronizados, sem leakage de tenant ou existência de recursos

## 5. Endpoint MCP e adapter de protocolo

- [x] 5.1 Fixar e instalar o SDK oficial TypeScript compatível com Next.js/Node atual
- [x] 5.2 Implementar `/api/mcp` com transporte Web Standard Streamable HTTP stateless e limite de body
- [x] 5.3 Implementar autenticação Bearer, `WWW-Authenticate`, validação de Host/Origin e HTTPS obrigatório em produção
- [x] 5.4 Implementar catálogo de prompts/resources e seleção por `X-MCP-Agent-ID`, com fallback para `agente_padrao_id`
- [x] 5.5 Implementar solicitação de aprovação com hash canônico, TTL de 15 minutos, retry com `aprovacao_id`, consumo único transacional e idempotência
- [x] 5.6 Criar testes de contrato MCP: initialize, catálogo, list tools/resources/prompts, call válida, tool inválida, auth e payload malformado

## 6. Tools CRM

- [x] 6.1 Implementar tools read de leads, funil, produtos do lead, parcelas, financeiro, pendências, metas, equipe, PDVs, produtos, resumo e relatórios
- [x] 6.2 Implementar tools write de leads, parcelas, metas, equipe, PDVs, produtos e upload, sempre via núcleo compartilhado
- [x] 6.3 Implementar aprovação vinculada a argumentos e contratos especiais: PDF base64 ≤10 MB e exportação EMPRESA como SQLite sanitizado sem WhatsApp, com VACUUM e recurso temporário de leitura única
- [x] 6.4 Garantir ausência total de tools de WhatsApp e bloqueio de outbound em movimento de lead MCP
- [x] 6.5 Criar testes de paridade HTTP/MCP e testes de isolamento multi-tenant/PDV para cada tool

## 7. Agentes, API keys e auditoria

- [x] 7.1 Implementar API de CRUD/publicação/teste de agentes e presets inspirados em padrões oficiais
- [x] 7.2 Implementar presets de exploração, planejamento, análise de leads, qualificação, follow-up, financeiro, equipe, UX/UI trends e component trends
- [x] 7.3 Implementar auditoria atômica em mutações, redaction, correlation ID, rate limit SQLite e limpeza diária após 365 dias em lotes de 1.000
- [x] 7.4 Implementar consulta de histórico com paginação, filtros e escopo do titular
- [x] 7.5 Implementar aprovação pontual persistida para clientes MCP sem elicitação

## 8. Módulo frontend de agentes

- [x] 8.0 Criar módulo MVVM `agentes` com `page.tsx`, `hooks/use-agentes-module.ts`, `types.ts`, `index.ts` e components
- [x] 8.1 Criar rota no dashboard e item de navegação visível conforme perfil
- [x] 8.2 Implementar catálogo pesquisável, filtros, empty states, skeleton e estados de erro
- [x] 8.3 Implementar editor de instruções, tools por classe, autonomia segura, rascunho e publicação imutável
- [x] 8.4 Implementar seção de API keys com criação, revelação única, cópia, revogação e rotação
- [x] 8.5 Implementar teste manual sem LLM, dry-run transacional sem efeitos externos, execução real separada e histórico filtrável
- [x] 8.6 Aplicar WAI-ARIA, foco, teclado, contraste e responsividade; validar com componente base do projeto

## 9. Rollout e documentação

- [x] 9.1 Adicionar `MCP_ENABLED=false`, allowlist `MCP_TOOLS_ENABLED` vazia e `MCP_MODE=shadow|read|approved_write|full_write`, implementando a matriz de precedência do design D11
- [x] 9.2 Criar guia de conexão para Claude/Cursor/OpenAI e exemplos de Bearer, initialize, list e call
- [x] 9.3 Documentar suporte, limites, retenção de auditoria, aprovação, revogação e ausência de WhatsApp
- [x] 9.4 Criar runbook de diagnóstico, rollback da feature flag, rotação do pepper e impacto da rotação de chaves
- [x] 9.5 Validar em staging: initialize, catálogo, tools read/write, 401/403/404/409/429, revogação, aprovação e isolamento de tenants
- [x] 9.6 Fazer rollout read-only, depois escrita com aprovação, depois escrita completa; observar auditoria, latência, locks SQLite e taxa de erro

## 10. Estratégia de testes e evidências

- [x] 10.1 Implementar TDD por fatia vertical nas seams de domínio, HTTP, MCP e browser, sem testes acoplados a internals
- [x] 10.2 Criar fixtures com duas empresas, dois PDVs, CONTA_EMPRESA, ADMINISTRADOR, GERENTE, COLABORADOR, GERENTE sem PDV e inativo
- [x] 10.3 Cobrir as 54 tools com contrato/categoria/escopo e paridade HTTP/MCP; provar ausência de tools/outbound de WhatsApp
- [x] 10.4 Testar aprovação adulterada, replay concorrente, idempotência, revogação, rate limit, payloads e Host/Origin
- [x] 10.5 Validar browser desktop/móvel, teclado/foco, dialogs, key uma única vez, dry-run sem efeitos e execução real separada
- [x] 10.6 Delegar somente scouts read-only e fatias independentes; integração e gates pelo agente principal; review de segurança nos pontos críticos
- [x] 10.7 Registrar `pnpm run lint:fast`, testes focados/callers, build staging, MCP/browser aplicáveis e evidências por release
- [x] 10.8 Restringir produção a health/smoke read-only; proibir testes destrutivos em tenants reais e permitir canário somente com aprovação explícita
