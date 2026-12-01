# Design — MCP Pessoal do CRM

**Data:** 2026-11-25
**Status:** aguardando aprovação
**Change OpenSpec:** `openspec/changes/mcp-pessoal-crm/`

## Objetivo

Permitir que um usuário conecte Claude, Cursor, OpenAI ou outro cliente MCP ao CRM por uma API key pessoal. A credencial deve conceder exatamente a visibilidade e a responsabilidade do titular, revogáveis imediatamente, com WhatsApp integralmente fora do escopo.

O CRM também será a fonte de configuração de perfis de agentes executáveis: nome, descrição, instruções, modelo recomendado, tools permitidas, autonomia e modo de ativação. O agente externo orquestra; o CRM autoriza, audita e fornece as operações.

## Decisões confirmadas

1. **Arquitetura:** MCP HTTP dentro do processo Next.js atual; módulos de domínio compartilhados por rotas e tools.
2. **Modelo de agentes:** perfis executáveis/configuráveis no CRM; MCP os expõe como prompts/resources.
3. **Transporte:** Streamable HTTP stateful com `Mcp-Session-Id`, TTL e revalidação por requisição, SDK oficial TypeScript, endpoint `/api/mcp`.
4. **Escopo:** mesma visibilidade e permissões do titular, revalidadas por requisição.
5. **WhatsApp:** nenhuma tool, leitura, escrita, automação outbound ou configuração.

## Arquitetura

```text
Cliente MCP
  │ Authorization: Bearer crm_...
  ▼
Next.js /api/mcp
  ├─ valida key (hash + pepper + revogação + expiração)
  ├─ revalida titular → cargo → perfil → PDV
  ├─ aplica feature flags e allowlist de tools
  ├─ resolve agente publicado e tools permitidas
  ├─ exige aprovação quando a classe de efeito exigir
  ├─ executa operação no núcleo de domínio
  └─ grava auditoria + devolve resultado tipado
          │
          ▼
      Prisma / SQLite
```

O MCP não copia queries. Cada tool chama a mesma operação de domínio chamada pela rota HTTP. Isso concentra correção, aumenta testabilidade e impede divergência entre web e agente.

## Credencial e autorização

A chave terá alta entropia. O banco guardará apenas prefixo público e HMAC-SHA-256 com pepper de servidor. A conta da empresa e o funcionário `ADMINISTRADOR` têm exatamente a mesma autoridade funcional, inclusive no MCP e sem filtro de PDV; apenas suas identidades de auditoria e ownership são distintas. Perfil, cargo, PDV e estado ativo serão revalidados em cada chamada.

Correção obrigatória antes do rollout: `GERENTE` sem PDV hoje pode cair no fallback de empresa. A nova política falha fechada.

## Capacidades

Cobre leads, funil, produtos do lead, parcelas, financeiro, pendências, metas, equipe, PDVs, catálogo de produtos, resumo, relatórios, upload e exportação permitida. Ferramentas sensíveis, destrutivas ou financeiras exigem aprovação explícita. A exportação MCP é exclusiva de EMPRESA e gera SQLite sanitizado do tenant, sem tabelas/registros, anexos, mídia ou segredos de WhatsApp/Evolution, com VACUUM após a limpeza.

O movimento de lead por MCP altera o lead e executa uma exceção interna de segurança: cancela somente agendamentos pendentes/processando incompatíveis do próprio lead, sem expor dados, criar mensagens/agendamentos, chamar Evolution ou disparar outbound. Falha nesse cancelamento reverte a movimentação.

## Agentes e UX

Catálogo com presets inspirados nos padrões convergentes de Claude Code, OpenAI Agents, Copilot Studio, CrewAI e LangGraph. Presets são operacionais, sem alegar vínculo oficial.

A tela única usa padrões oficiais Carbon, Polaris, shadcn/Radix e WAI-ARIA: catálogo pesquisável, progressive disclosure, editor de prompt, tools por categoria de efeito, autonomia segura, preview, histórico e empty states distintos. API keys são criadas/revogadas na mesma tela; o segredo aparece uma única vez. Agentes podem ser pessoais ou compartilhados pela empresa, sempre executados com as permissões do titular da key. O teste é manual, sem LLM, e escritas usam dry-run transacional.

## Segurança e operação

- Bearer nunca logado; payload e prompts sensíveis redigidos.
- Auditoria persistente e atômica em mutações; retenção de 365 dias com limpeza diária.
- Aprovação de uso único vinculada a argumentos canônicos, expira em 15 minutos; toda mutação é idempotente.
- Rate limit SQLite: 120 leituras/min e 30 escritas/min por key.
- `MCP_ENABLED=false`, `MCP_TOOLS_ENABLED` vazio e `MCP_MODE=shadow` por padrão.
- Rollout: shadow → read → approved_write → full_write; ações críticas sempre exigem aprovação.
- Sem sidecar: uma unidade systemd, um banco, um cache.

## Testes e produção

TDD por fatia vertical nas seams de domínio, HTTP, MCP e browser. Fixtures cobrem duas empresas/PDVs e quatro identidades, incluindo paridade entre conta EMPRESA e funcionário ADMINISTRADOR. As 54 tools têm contrato, categoria e escopo; aprovação, replay, idempotência e ausência de WhatsApp têm testes específicos. Scouts são read-only; agentes auxiliares não fazem deploy nem mutam produção; o agente principal integra e executa os gates.

Staging usa diretório, build, serviço, porta 3334, banco, uploads e segredos separados, sem outbound real. Produção tem snapshot diário por `VACUUM INTO`, integridade/SHA-256 e retenção 14 diários/8 semanais/12 mensais. Migração exige backup local novo e restauração ensaiada; o usuário aceitou o risco de manter tudo no mesmo disco. Storage externo/GPG é opcional. Restore drill mensal comprova recuperação. Rollback usa flag/release anterior, nunca restore automático do banco. Produção recebe apenas smoke read-only.

## Fontes primárias de pesquisa

- MCP TypeScript SDK: https://github.com/modelcontextprotocol/typescript-sdk
- MCP specification/security: https://github.com/modelcontextprotocol/modelcontextprotocol
- Anthropic subagents: https://code.claude.com/docs/en/sub-agents
- OpenAI Agents: https://openai.github.io/openai-agents-python/agents
- LangGraph Graph API: https://docs.langchain.com/oss/python/langgraph/graph-api
- Copilot Studio agents: https://learn.microsoft.com/en-us/microsoft-copilot-studio/agents-overview
- CrewAI agents: https://docs.crewai.com/en/concepts/agents
- Carbon Design System: https://www.carbondesignsystem.com/
- Shopify Polaris: https://shopify.dev/docs/api/app-home/latest/web-components/feedback-and-status-indicators/empty-state
- WAI-ARIA APG: https://www.w3.org/WAI/ARIA/apg/
- shadcn/ui: https://ui.shadcn.com/docs

## Fora do escopo

Execução de LLM dentro do CRM, OAuth/OIDC, sidecar, automações WhatsApp, agendamento de agentes e novos recursos de CRM sem adapter web equivalente.

## Aprovação necessária

Aprovando este design, a próxima etapa será a decomposição executável em tasks de implementação e, somente depois, código. A change OpenSpec já contém proposta, design, requirements e tasks.
