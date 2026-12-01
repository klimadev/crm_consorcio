## Context

O CRM Consórcio é uma aplicação Next.js com App Router, Prisma e SQLite, implantada como um processo único por systemd. A API web autentica por JWT em cookie e distribui autorização entre `src/lib/permissoes.ts`, guards de rota e filtros por perfil. Não existe API key pessoal, núcleo de domínio compartilhado entre adapters nem trilha de auditoria das rotas de lead.

O objetivo é servir um MCP pessoal pelo mesmo processo, sem ampliar os privilégios do titular e sem expor WhatsApp. O CRM também deve ser a fonte de configuração de perfis de agentes executados por clientes MCP externos.

## Goals / Non-Goals

**Goals:**

- API key pessoal, revogável, com expiração opcional e autorização derivada do titular atual.
- Endpoint MCP Streamable HTTP stateless, executado no processo Next.js atual.
- Núcleo de domínio único, reutilizado por rotas HTTP e tools MCP.
- Allowlist completa das capacidades não-WhatsApp que o titular já pode usar.
- Perfis de agentes com instruções, tools permitidas, autonomia e versões publicadas.
- Auditoria confiável, rate limit e rollout reversível.
- UI acessível e consistente com os padrões atuais do projeto e research oficial de UX.

**Non-Goals:**

- Não executar modelos de IA dentro do CRM nesta primeira versão.
- Não enviar, ler, agendar ou configurar WhatsApp via MCP.
- Não criar OAuth multi-tenant; a credencial inicial é uma API key pessoal emitida pelo CRM.
- Não criar um sidecar/serviço MCP separado.
- Não expor dados de outra empresa, outro PDV ou outro titular.
- Não transformar toda a API web em API pública; somente a interface MCP usa API key.

## Decisions

### D1 — Núcleo de domínio compartilhado como seam único

**Decisão:** Extrair incrementally operações de domínio para módulos profundos em `src/modules/<dominio>/server/`, com interfaces orientadas a caso de uso. Cada operação recebe um `ContextoOperacao` já autenticado e devolve resultado tipado; implementações concentram filtro por perfil, Zod, transação, regra de negócio e auditoria.

**Interface:** `executar(contexto, entrada)`. O contexto carrega `id_usuario`, `id_empresa`, `perfil`, `id_pdv`, `id_chave_api`, `origem` e correlation ID. A interface não expõe Prisma nem detalhes HTTP.

**Alternativas rejeitadas:** copiar queries nas tools; MCP chamando a própria API por loopback; um único service genérico. As duas últimas adicionam acoplamento/deploy ou duplicam a interface.

**Por quê:** maior leverage, uma correção vale para HTTP e MCP, e testes atravessam a mesma seam que os callers.

### D2 — API key como segunda forma de produzir o mesmo contexto de autorização

**Decisão:** `Authorization: Bearer <api_key>` é resolvido em `ChaveApi` e revalida a identidade atual do titular. A chave guarda `tipo_titular` (`FUNCIONARIO` ou `CONTA_EMPRESA`), `id_titular`, `id_empresa`, `id_pdv`, perfil derivado e flags de estado; perfil e PDV são revalidados no banco a cada requisição, não copiados como snapshot permanente. O perfil `EMPRESA` é derivado do cargo `ADMINISTRADOR` do funcionário ou da identidade da conta da empresa; não representa um quarto perfil de acesso.

**Equivalência obrigatória:** a conta da empresa e o funcionário com cargo `ADMINISTRADOR` possuem exatamente a mesma autoridade funcional sobre a empresa, inclusive no MCP. Todas as capabilities marcadas como EMPRESA DEVEM funcionar para ambos, sem filtro de PDV, incluindo aprovação, gestão da empresa, exportação e administração de keys. Eles não compartilham `id_titular`: auditoria, ownership de agentes pessoais e revogação continuam distinguindo quem executou a ação.

**Decisão de segurança:** o segredo em claro existe somente na resposta de criação. O banco armazena HMAC-SHA-256 do segredo com pepper de servidor e um prefixo público para busca. Revogação e expiração são verificadas antes de qualquer consulta de domínio.

**Por quê:** revogação imediata, titular desativado perde acesso e mudança de cargo/PDV não deixa privilégio antigo.

### D3 — MCP stateful no mesmo processo Next.js

**Decisão:** `POST/GET/DELETE /api/mcp` usa o SDK oficial TypeScript e transporte Web Standard Streamable HTTP em modo stateful (`sessionIdGenerator` com UUID). O `initialize` cria um `McpServer` e um transporte mantidos em memória, identificados por `Mcp-Session-Id`; as requisições seguintes reutilizam a sessão. Cada requisição revalida a API key, o agente e as permissões atuais, e rejeita a sessão se a identidade autorizada mudou. Sessões expiram por inatividade (`MCP_SESSION_TTL_MS`, padrão 30 minutos) e o mapa é limitado por `MCP_MAX_SESSIONS` (padrão 128).

**Por quê:** uma unidade systemd, um banco, um cache e uma política de rede; sem sidecar nem proxy loopback.

**Atenção:** o endpoint usa o runtime Node.js e deve limitar tamanho do body, validar Host/Origin e aceitar HTTPS em produção.

**Atenção:** o estado de sessão é local ao processo. Reinício, deploy ou escala horizontal invalidam sessões e exigem novo `initialize`; o cliente deve tratar `404` como sessão expirada.

### D4 — Allowlist fechada, versionada e com uma categoria de efeito

Cada tool possui nome estável em snake_case, descrição, input schema Zod, output tipado, versão e exatamente uma categoria principal: `read`, `write`, `sensitive`, `destructive` ou `financial_write`. `sensitive` cobre exportação e alteração de senha; `financial_write` cobre geração/alteração de plano, pagamento, reabertura e cancelamento; exclusões são sempre `destructive`. A categoria determina autonomia, aprovação e rate limit.

**Matriz fechada.** `Todos` significa os três perfis, sempre limitados ao escopo do titular. EMPRESA inclui tanto a conta da empresa quanto qualquer funcionário `ADMINISTRADOR`, sem distinção de autoridade nem filtro de PDV. EMPRESA/GERENTE em equipe obedecem adicionalmente às regras de cargo e PDV já existentes. Cada linha é um contrato independente.

| Tool | Operação web canônica | Perfis | Efeito |
|---|---|---|---|
| `crm_leads_list` | listar leads | Todos | `read` |
| `crm_lead_get` | obter lead visível | Todos | `read` |
| `crm_leads_sync` | versão leve do kanban | Todos | `read` |
| `crm_stages_list` | `GET /api/estagios` | Todos | `read` |
| `crm_lead_create` | criar lead | Todos | `write` |
| `crm_lead_update` | editar lead; `data_venda` só EMPRESA | Todos | `write` |
| `crm_lead_move` | mover lead | Todos | `write` |
| `crm_lead_approve` | `POST /api/leads/[id]/aprovar` | EMPRESA | `write` |
| `crm_lead_delete` | `DELETE /api/leads/[id]` | EMPRESA, GERENTE | `destructive` |
| `crm_lead_transfer_create` | criar transferência como origem | COLABORADOR, no próprio PDV | `write` |
| `crm_lead_transfer_respond` | responder transferência como destino | COLABORADOR, no próprio PDV | `write` |
| `crm_lead_transfer_cancel` | cancelar transferência como origem | COLABORADOR, no próprio PDV | `write` |
| `crm_leads_redistribute` | `POST /api/leads/redistribuir-em-atendimento` | EMPRESA, GERENTE | `write` |
| `crm_lead_products_list` | listar produtos do lead | Todos | `read` |
| `crm_lead_product_attach` | anexar produto ao lead | Todos | `write` |
| `crm_lead_product_update` | editar produto do lead | Todos | `write` |
| `crm_lead_product_remove` | remover produto do lead | Todos | `destructive` |
| `crm_pendings_list` | pendências dinâmicas globais | Todos | `read` |
| `crm_lead_pendings_list` | pendências dinâmicas por lead | Todos | `read` |
| `crm_pendings_recalculate` | `POST /api/pendencias` | EMPRESA | `write` |
| `crm_parcels_list` | `GET /api/parcelas` | Todos | `read` |
| `crm_parcel_plan_generate` | gerar plano | EMPRESA, GERENTE | `financial_write` |
| `crm_parcel_plan_update` | alterar plano | EMPRESA, GERENTE | `financial_write` |
| `crm_parcel_plan_delete` | excluir plano | EMPRESA, GERENTE | `destructive` |
| `crm_parcel_update` | alterar parcela | EMPRESA, GERENTE | `financial_write` |
| `crm_parcel_pay` | registrar pagamento | EMPRESA, GERENTE | `financial_write` |
| `crm_parcel_cancel` | cancelar parcela(s) | EMPRESA, GERENTE | `financial_write` |
| `crm_parcel_reopen` | reabrir parcela | EMPRESA, GERENTE | `financial_write` |
| `crm_parcel_delete` | excluir parcela | EMPRESA, GERENTE | `destructive` |
| `crm_receipts_summary` | resumo de recebimentos | EMPRESA | `read` |
| `crm_receipts_portfolio` | carteira de recebimentos | EMPRESA | `read` |
| `crm_goals_list` | listar metas | Todos, com escopo atual | `read` |
| `crm_goal_progress` | progresso de meta | Todos, com escopo atual | `read` |
| `crm_goals_ranking` | ranking de metas | Todos, com escopo atual | `read` |
| `crm_goal_create` | criar meta | EMPRESA, GERENTE no próprio PDV | `write` |
| `crm_goal_update` | editar meta | EMPRESA, GERENTE no próprio PDV | `write` |
| `crm_goal_deactivate` | desativar meta | EMPRESA, GERENTE no próprio PDV | `destructive` |
| `crm_employees_list` | `GET /api/funcionarios` | EMPRESA, GERENTE | `read` |
| `crm_employee_create` | criar funcionário | EMPRESA, GERENTE conforme cargo/PDV | `write` |
| `crm_employee_update` | editar funcionário | EMPRESA, GERENTE conforme cargo/PDV | `write` |
| `crm_employee_batch_update` | ações em lote | EMPRESA, GERENTE conforme cargo/PDV | `write` |
| `crm_employee_password_change` | alteração de senha | EMPRESA, GERENTE conforme cargo/PDV | `sensitive` |
| `crm_employee_inactivate` | inativação com reatribuição | EMPRESA, GERENTE conforme cargo/PDV | `destructive` |
| `crm_pdvs_list` | `GET /api/pdvs` | Todos, com escopo atual | `read` |
| `crm_pdv_create` | criar PDV | EMPRESA | `write` |
| `crm_pdv_update` | editar PDV | EMPRESA | `write` |
| `crm_pdv_delete` | excluir PDV | EMPRESA | `destructive` |
| `crm_products_list` | listar catálogo | Todos | `read` |
| `crm_product_get` | obter produto | Todos | `read` |
| `crm_product_create` | criar produto | EMPRESA, GERENTE | `write` |
| `crm_product_update` | editar produto | EMPRESA, GERENTE | `write` |
| `crm_dashboard_summary` | `GET /api/resumo` | Todos | `read` |
| `crm_document_upload` | `POST /api/upload` | Todos | `write` |
| `crm_backup_export` | backup sanitizado derivado de `GET /api/backup/export` | EMPRESA | `sensitive` |

**Contratos especiais:** upload recebe somente PDF em base64, MIME `application/pdf`, máximo 10 MB decodificados; não aceita URL remota nem caminho local. Exportação gera recurso MCP temporário com SQLite somente do tenant e sem tabelas/registros, anexos, mídia ou segredos de WhatsApp/Evolution; a cópia passa por `VACUUM` após a sanitização. TTL de 15 minutos, limite de 100 MB e remoção após leitura única ou expiração; não devolve caminho do servidor. Não existem tools para pendência manual, login, logout, cadastro, impersonação, internal/dev, IA laboratorial ou qualquer rota de WhatsApp.

### D5 — Movimento de lead sem outbound de WhatsApp

A transição MCP atualiza o lead e cancela apenas agendamentos PENDENTES/PROCESSANDO do próprio lead cuja condição de estágio ficou incompatível. Essa é uma exceção interna de segurança: a tool pode atualizar o estado do agendamento para `CANCELADO`, sem ler ou devolver template, telefone, conversa, mídia ou conteúdo, sem criar agendamento/mensagem e sem chamar Evolution. Nenhuma automação `LEAD_STAGE_CHANGED` é executada pela origem MCP.

O adapter MCP não importa módulos de WhatsApp: a operação de domínio recebe a política `permitir_outbound_whatsapp: false` e chama a porta interna de cancelamento. A operação web mantém seu comportamento atual. Se a proteção de cancelamento falhar, toda a movimentação falha; não se confirma lead movido com risco de outbound incompatível.

### D6 — Perfis pessoais e compartilhados, sem escalonamento

`Agente` pertence à empresa e ao criador e possui `visibilidade: PESSOAL | EMPRESA`. PESSOAL só é lido/editado pelo criador. EMPRESA é publicado/editado somente por EMPRESA ou pelo criador, e pode ser lido/executado por usuários da mesma empresa. Executar um perfil compartilhado nunca usa as permissões do criador: a autorização é sempre do titular da API key, com interseção entre tools do perfil e permissões atuais desse titular.

`AgenteVersao` guarda snapshot imutável de instruções, modelo recomendado, tools, autonomia e modo. Modos: `AUTOMATICO`, `HANDOFF`, `SELECAO`; `AGENDADO` fica fora da primeira versão.

### D7 — Seleção stateless do agente e autonomia

Cada requisição seleciona o agente por `X-MCP-Agent-ID`; se ausente, usa `agente_padrao_id` da API key. O agente precisa estar publicado, ativo e visível ao titular. Sem agente válido, `tools/list` retorna catálogo vazio e `tools/call` é negado. A versão publicada atual é registrada na auditoria; mudança de cargo/PDV é reavaliada em cada requisição.

Leitura é `AUTONOMA`. Escrita comum aceita `AUTONOMA` ou `APROVAR` no perfil, com `APROVAR` como default. `sensitive`, `destructive` e `financial_write` são sempre `APROVAR`, inclusive no modo `full_write`; nenhum perfil pode torná-las autônomas.

### D8 — Aprovação ligada aos argumentos e consumo único

Toda mutação recebe `chave_idempotencia` (UUID). Quando exige aprovação, a primeira chamada cria `SolicitacaoAprovacao` e retorna `APROVACAO_NECESSARIA` com `solicitacao_id`, ação, recurso, resumo redigido, expiração de 15 minutos e correlation ID. O registro vincula API key, agente e versão, tool e versão, recurso, chave de idempotência e SHA-256 do JSON canônico dos argumentos de domínio.

Após aprovar no histórico, o cliente repete a mesma tool com os mesmos argumentos, a mesma chave e `aprovacao_id`. Qualquer alteração invalida o hash. A aprovação é de uso único e seu consumo ocorre na mesma transação da mutação; replay, expiração, revogação ou mismatch são rejeitados sem efeito. Repetir uma operação já concluída com a mesma chave retorna o resultado idempotente, sem nova mutação.

### D9 — Teste de agente sem LLM e sem efeito externo

A UI executa um plano manual: usuário escolhe agente, tool e argumentos JSON. Não há LLM nem escolha autônoma de tools no CRM. Leituras são executadas e redigidas; escritas rodam em modo dry-run dentro de transação revertida, com validação, autorização e aprovação avaliadas, mas sem commit, cache invalidation, arquivo, exportação ou efeito externo. O painel mostra cada decisão e correlation ID. Execução real é uma ação separada e segue o fluxo normal de aprovação.

### D10 — Auditoria atômica, retenção e rate limit

`AuditoriaMcp` registra início/fim, key, agente, tool, recurso, correlação, resultado, duração e decisão, sem segredos ou payload sensível. Em mutações, a finalização da auditoria participa da mesma transação da mutação; se a auditoria final falhar, a mutação também falha. Leituras e negações gravam início/fim sem transação de domínio.

Retenção: 365 dias, limpeza diária em lotes de 1.000 registros, índices por `criado_em`, key, titular, empresa, agente e correlation ID. Rate limit persistido em SQLite: 120 leituras/min e 30 escritas/min por key; `sensitive`, `destructive` e `financial_write` contam no limite de escrita. 429 inclui `Retry-After`.

### D11 — Rollout com precedência explícita

`MCP_ENABLED` liga o endpoint; `MCP_TOOLS_ENABLED` é uma lista de nomes e vazio significa nenhuma tool; `MCP_MODE` define o comportamento. A tool só executa se estiver na interseção de allowlist global, agente, permissão do titular e modo.

| Modo | Protocolo/catálogo | `tools/call` |
|---|---|---|
| `shadow` | initialize, prompts/resources e tools/list habilitados | registra intenção redigida e retorna `SHADOW_ONLY`; não consulta nem muta domínio |
| `read` | catálogo somente de leitura | executa `read`; demais retornam `READ_ONLY_MODE` |
| `approved_write` | catálogo habilitado | executa leitura e mutações somente com aprovação válida |
| `full_write` | catálogo habilitado | respeita autonomia do agente; classes críticas continuam exigindo aprovação |

Defaults de produção: `MCP_ENABLED=false`, `MCP_TOOLS_ENABLED` vazio e `MCP_MODE=shadow`. Desligar `MCP_ENABLED` interrompe o endpoint sem rollback de banco.

### D12 — Gestão administrativa e rotação de API keys

Cada titular cria e rotaciona somente as próprias keys. EMPRESA pode listar metadados e revogar keys de funcionários da própria empresa, mas não criar/rotacionar em nome deles nem obter segredos. GERENTE/COLABORADOR não gerenciam keys de terceiros.

Rotação cria novo ID e novo segredo, revoga atomicamente a key antiga e não oferece janela de sobreposição. O segredo novo aparece uma única vez; perda exige nova rotação. A revogação vale na requisição seguinte.

### D13 — Testes automáticos, delegação e evidências

Implementação segue TDD por fatia vertical. Seams: `executar(contexto, entrada)`, contratos HTTP, protocolo MCP e browser real. Fixtures cobrem duas empresas, dois PDVs, `CONTA_EMPRESA`, `FUNCIONARIO ADMINISTRADOR`, `GERENTE`, `COLABORADOR`, GERENTE sem PDV e inativo. Cada uma das 54 tools tem contrato/categoria/escopo; operações migradas têm paridade HTTP/MCP.

Scouts são read-only; implementadores recebem fatias independentes; o agente principal integra e executa os gates. Reviewer/security-reviewer revisa pontos críticos. Agentes auxiliares não fazem deploy, restart, migração ou escrita em produção. Gates incluem `pnpm run lint:fast`, testes focados e callers, build em staging, protocolo e browser quando aplicável. Produção recebe apenas smoke read-only; nenhum teste destrutivo em tenant real.

### D14 — Staging isolado, backup e recuperação

Staging usa diretório de release, `.next`, serviço systemd, porta 3334, banco, uploads, temporários e segredos separados. Nunca compartilha `DATABASE_URL` nem arquivos de produção; jobs/webhooks/Evolution ficam desabilitados.

Produção tem snapshot diário por `VACUUM INTO`, fora do webroot, com SHA-256, `PRAGMA integrity_check` e retenção de 14 diários/8 semanais/12 mensais. Migração exige snapshot novo e restauração ensaiada em staging. Restore drill mensal comprova recuperação. Backup inválido bloqueia migração. Em 2026-11-26, o usuário aceitou manter tudo no mesmo disco e assumir o risco de perda do servidor inteiro; backup local restaurável libera migração. Storage externo/GPG é opcional e, quando configurado, usa dispositivo separado e envia snapshot + manifesto criptografados.

Schema inicial é aditivo. Deploy segue staging → backup/restore válidos → migração aditiva quando aplicável → `pnpm build` → `systemctl restart crmconsorcio` imediatamente → health/smoke read-only. Rollback desliga MCP e restaura release anterior sem contrair schema. Restore integral de produção nunca é automático: exige aprovação e análise de perda de escritas.

## Risks / Trade-offs

- **[Prisma/SQLite]** MCP e web no mesmo processo aumentam contenção de escrita → **Mitigação:** transações curtas, WAL já existente, rate limit e rollout por tool.
- **[SDK MCP]** transporte/versionamento pode evoluir → **Mitigação:** fixar versão no `package.json`, testes de contrato MCP e adapter isolado.
- **[Domain core]** extração ampla cria risco de regressão → **Mitigação:** adapter por adapter, paridade de testes antes do corte e nenhuma reescrita oportunista.
- **[Aprovação via MCP]** clientes sem suporte a elicitação podem falhar em escrita → **Mitigação:** solicitação persistida, decisão no CRM e retry com `aprovacao_id`; leitura funciona imediatamente.
- **[Gerente sem PDV]** código atual cai em fallback de empresa → **Mitigação:** corrigir para escopo vazio/403 antes de habilitar MCP.
- **[Revogação]** validação por request exige consulta ao banco → **Mitigação:** hash indexado e chave pepperada; medir latência.
- **[Dados pessoais]** auditoria e histórico podem ampliar retenção → **Mitigação:** redacted payloads, TTL documentado, export/delete conforme política existente.
- **[WhatsApp]** Cancelar agendamento ainda toca domínio WhatsApp → **Mitigação:** exceção interna mínima e transacional; nenhuma exposição de dados, mensagem, criação ou automação outbound via MCP.

## Migration / Rollout

1. Corrigir escopos inseguros e unificar guards; testes de regressão.
2. Introduzir núcleo de domínio por adapter, sem mudar URL nem contrato web.
3. Adicionar schema e desabilitar feature por padrão.
4. Implementar API key e UI de gestão; testar criação/revogação.
5. Publicar endpoint MCP desabilitado; validar initialize/list/call em staging.
6. Ativar catálogo e tools somente leitura em ambiente controlado.
7. Ativar escrita com aprovação por perfil/capability.
8. Ativar escrita completa após observação de auditoria, latência e erros.

## Open Questions

Não há perguntas bloqueantes. OAuth/OIDC pode ser avaliado em fase posterior e não é necessário para esta entrega.
