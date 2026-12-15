import type { CategoriaEfeito } from "@/lib/dominio";
import type { Perfil } from "@/lib/tipos";

export type DominioMcp =
  | "leads"
  | "funil"
  | "pendencias"
  | "financeiro"
  | "metas"
  | "equipe"
  | "pdvs"
  | "produtos"
  | "dashboard"
  | "documentos"
  | "backup"
  | "desempenho"
  | "whatsapp"
  | "auditoria"
  | "admin"
  | "historico";

export type RestricaoToolMcp =
  | "DATA_VENDA_SOMENTE_EMPRESA"
  | "COLABORADOR_PROPRIO_PDV"
  | "ESCOPO_ATUAL"
  | "GERENTE_PROPRIO_PDV"
  | "CARGO_E_PDV"
  | "SOMENTE_PDF_BASE64_MAX_10MB"
  | "BACKUP_SANITIZADO_TEMPORARIO";

export type DefinicaoToolMcp = {
  nome: string;
  versao: 1;
  descricao: string;
  dominio: DominioMcp;
  categoria: CategoriaEfeito;
  perfisPermitidos: readonly Perfil[];
  restricoes?: readonly RestricaoToolMcp[];
};

const TODOS: readonly Perfil[] = ["EMPRESA", "GERENTE", "COLABORADOR"];
const EMPRESA_GERENTE: readonly Perfil[] = ["EMPRESA", "GERENTE"];
const EMPRESA: readonly Perfil[] = ["EMPRESA"];
const COLABORADOR: readonly Perfil[] = ["COLABORADOR"];

export const CATALOGO_MCP: readonly DefinicaoToolMcp[] = [
  { nome: "crm_leads_list", versao: 1, descricao: "Aceita periodo humanizado (ex.: ultimos 32 dias, este mes) resolvido no servidor, alem de datas explicitas. Lista os leads visíveis ao titular com os dados de triagem. Use para uma visão geral do funil; para um lead específico prefira crm_lead_get. Não altera dados.", dominio: "leads", categoria: "read", perfisPermitidos: TODOS },
  { nome: "crm_lead_get", versao: 1, descricao: "Obtém os detalhes de um lead visível ao titular. Informe o UUID do lead. Use quando já existe um lead identificado e você precisa do registro completo.", dominio: "leads", categoria: "read", perfisPermitidos: TODOS },
  { nome: "crm_leads_sync", versao: 1, descricao: "Retorna uma versão leve dos leads para sincronizar o kanban. Use para atualização incremental de tela, não para análise detalhada. Não altera dados.", dominio: "leads", categoria: "read", perfisPermitidos: TODOS },
  { nome: "crm_stages_list", versao: 1, descricao: "Lista todos os estágios do funil com UUID, nome, ordem e tipo. Aceita pagina/limite e devolve total/total_paginas quando paginado. Use antes de mover ou criar leads para descobrir o id_estagio correto. Não altera dados.", dominio: "funil", categoria: "read", perfisPermitidos: TODOS },
  { nome: "crm_lead_create", versao: 1, descricao: "Cria um lead no escopo do titular. Exige nome, telefone, valor do consórcio e estágio; id_funcionario é opcional para empresa ou gerente. Use apenas quando o lead ainda não existe.", dominio: "leads", categoria: "write", perfisPermitidos: TODOS },
  { nome: "crm_lead_update", versao: 1, descricao: "Edita os campos permitidos de um lead existente. Informe o UUID do lead e ao menos um campo; data_venda é restrita à empresa. Não serve para mudar estágio, use crm_lead_move.", dominio: "leads", categoria: "write", perfisPermitidos: TODOS, restricoes: ["DATA_VENDA_SOMENTE_EMPRESA"] },
  { nome: "crm_lead_move", versao: 1, descricao: "Move um lead para outro estágio do funil. Informe o UUID do lead e o UUID do estágio de destino; motivo_perda é obrigatório ao mover para perda. Use crm_stages_list para descobrir o destino.", dominio: "leads", categoria: "write", perfisPermitidos: TODOS },
  { nome: "crm_lead_approve", versao: 1, descricao: "Aprova um lead pendente e registra a data e os responsáveis pela aprovação. Disponível apenas para o perfil EMPRESA. Não use para criar ou mover leads.", dominio: "leads", categoria: "write", perfisPermitidos: EMPRESA },
  { nome: "crm_lead_delete", versao: 1, descricao: "Exclui definitivamente um lead permitido. Informe o UUID do lead. Operação destrutiva: confirme com o usuário antes de chamar.", dominio: "leads", categoria: "destructive", perfisPermitidos: EMPRESA_GERENTE },
  { nome: "crm_lead_transfer_create", versao: 1, descricao: "Cria uma solicitação de transferência de um lead do colaborador autenticado para outro colaborador do mesmo PDV. Informe o UUID do lead e do destinatário. Não transfere imediatamente; o destino precisa aceitar.", dominio: "leads", categoria: "write", perfisPermitidos: COLABORADOR, restricoes: ["COLABORADOR_PROPRIO_PDV"] },
  { nome: "crm_lead_transfer_respond", versao: 1, descricao: "Responde uma transferência recebida, aceitando ou recusando. Informe o UUID do lead e a ação ACEITAR ou RECUSAR. Use apenas como colaborador de destino.", dominio: "leads", categoria: "write", perfisPermitidos: COLABORADOR, restricoes: ["COLABORADOR_PROPRIO_PDV"] },
  { nome: "crm_lead_transfer_cancel", versao: 1, descricao: "Cancela uma transferência criada pelo colaborador autenticado. Informe o UUID do lead. Use apenas enquanto a transferência estiver pendente.", dominio: "leads", categoria: "write", perfisPermitidos: COLABORADOR, restricoes: ["COLABORADOR_PROPRIO_PDV"] },
  { nome: "crm_leads_redistribute", versao: 1, descricao: "Redistribui leads em atendimento entre a equipe. Pode filtrar por critério, limite e PDV. Disponível para empresa e gerente; confirme o impacto antes de executar.", dominio: "leads", categoria: "write", perfisPermitidos: EMPRESA_GERENTE },
  { nome: "crm_lead_products_list", versao: 1, descricao: "Lista os produtos vinculados a um lead. Informe o UUID do lead. Use para consultar valores preenchidos e observações antes de anexar ou editar um produto.", dominio: "leads", categoria: "read", perfisPermitidos: TODOS },
  { nome: "crm_lead_product_attach", versao: 1, descricao: "Anexa um produto do catálogo a um lead. Informe o UUID do lead, o UUID do produto e os valores do layout. Use crm_products_list e crm_product_get para descobrir o produto e seu layout.", dominio: "leads", categoria: "write", perfisPermitidos: TODOS },
  { nome: "crm_lead_product_update", versao: 1, descricao: "Edita os valores ou observações de um produto já vinculado ao lead. Informe o UUID do lead e do vínculo leadProdutoId. Não cria um novo vínculo.", dominio: "leads", categoria: "write", perfisPermitidos: TODOS },
  { nome: "crm_lead_product_remove", versao: 1, descricao: "Remove um produto vinculado a um lead. Informe o UUID do lead e do vínculo leadProdutoId. Operação destrutiva: confirme antes de chamar.", dominio: "leads", categoria: "destructive", perfisPermitidos: TODOS },
  { nome: "crm_pendings_list", versao: 1, descricao: "Lista as pendências dinâmicas globais da empresa no escopo do titular. Aceita pagina/limite e devolve total/total_paginas quando paginado. As pendências são calculadas em tempo real. Não altera dados.", dominio: "pendencias", categoria: "read", perfisPermitidos: TODOS },
  { nome: "crm_lead_pendings_list", versao: 1, descricao: "Lista as pendências dinâmicas de um lead específico. Informe o UUID do lead. Use quando precisar do diagnóstico individual antes de agir.", dominio: "pendencias", categoria: "read", perfisPermitidos: TODOS },
  { nome: "crm_pendings_recalculate", versao: 1, descricao: "Recalcula as pendências da empresa a partir do estado atual dos leads. Disponível apenas para EMPRESA. Apesar de não receber parâmetros, grava o resultado do recálculo.", dominio: "pendencias", categoria: "write", perfisPermitidos: EMPRESA },
  { nome: "crm_parcels_list", versao: 1, descricao: "Lista parcelas visíveis, com filtros por lead, status e aba. Aceita pagina/limite (ou limit) e devolve total/total_paginas quando paginado. Use para cobrança ou acompanhamento financeiro. Não altera parcelas.", dominio: "financeiro", categoria: "read", perfisPermitidos: TODOS },
  { nome: "crm_parcel_plan_generate", versao: 1, descricao: "Gera o plano de parcelas de um lead. Exige UUID do lead, valor da parcela, quantidade e primeiro vencimento. Operação financeira: confirme os valores antes de executar.", dominio: "financeiro", categoria: "financial_write", perfisPermitidos: EMPRESA_GERENTE },
  { nome: "crm_parcel_plan_update", versao: 1, descricao: "Regenera o plano de parcelas de um lead com novos valor, quantidade e vencimento. Informe o UUID do lead. Operação financeira: confirme antes de executar.", dominio: "financeiro", categoria: "financial_write", perfisPermitidos: EMPRESA_GERENTE },
  { nome: "crm_parcel_plan_delete", versao: 1, descricao: "Exclui o plano de parcelas de um lead. Informe o UUID do lead e use forcar quando houver parcelas pagas. Operação destrutiva e financeira: confirme antes.", dominio: "financeiro", categoria: "destructive", perfisPermitidos: EMPRESA_GERENTE },
  { nome: "crm_parcel_update", versao: 1, descricao: "Edita valor, vencimento, pagamento, observação ou status de uma parcela. Informe o UUID da parcela e ao menos um campo. Operação financeira: confirme antes de executar.", dominio: "financeiro", categoria: "financial_write", perfisPermitidos: EMPRESA_GERENTE },
  { nome: "crm_parcel_pay", versao: 1, descricao: "Registra o pagamento de uma parcela. Informe o UUID da parcela e a data de pagamento. Operação financeira: confirme antes de executar.", dominio: "financeiro", categoria: "financial_write", perfisPermitidos: EMPRESA_GERENTE },
  { nome: "crm_parcel_cancel", versao: 1, descricao: "Cancela uma parcela pontual ou ela e as subsequentes. Informe o UUID da parcela, o modo e, se possível, o motivo. Operação financeira: confirme o alcance antes.", dominio: "financeiro", categoria: "financial_write", perfisPermitidos: EMPRESA_GERENTE },
  { nome: "crm_parcel_reopen", versao: 1, descricao: "Reabre uma parcela cancelada. Informe o UUID da parcela. Operação financeira: confirme antes de executar.", dominio: "financeiro", categoria: "financial_write", perfisPermitidos: EMPRESA_GERENTE },
  { nome: "crm_parcel_delete", versao: 1, descricao: "Exclui definitivamente uma parcela. Informe o UUID da parcela. Operação destrutiva e financeira: confirme antes de chamar.", dominio: "financeiro", categoria: "destructive", perfisPermitidos: EMPRESA_GERENTE },
  { nome: "crm_receipts_summary", versao: 1, descricao: "Resume os recebimentos da empresa com filtros de busca, período, PDV e funcionário. Use para indicadores consolidados; para a lista detalhada use crm_receipts_portfolio.", dominio: "financeiro", categoria: "read", perfisPermitidos: EMPRESA },
  { nome: "crm_receipts_portfolio", versao: 1, descricao: "Apresenta a carteira de recebimentos com filtros de busca, período, PDV e funcionário. Aceita pagina/limite (ou pagina/por_pagina) e devolve total/total_paginas quando paginado. Use para analisar parcelas e clientes individualmente. Não altera dados.", dominio: "financeiro", categoria: "read", perfisPermitidos: EMPRESA },
  { nome: "crm_goals_list", versao: 1, descricao: "Lista as metas do escopo atual, com filtro por equipe, mês e status. Aceita pagina/limite e devolve total/total_paginas quando paginado. Use para acompanhar metas existentes. Não cria nem altera metas.", dominio: "metas", categoria: "read", perfisPermitidos: EMPRESA_GERENTE, restricoes: ["ESCOPO_ATUAL"] },
  { nome: "crm_goal_progress", versao: 1, descricao: "Consulta o progresso de uma meta específica. Informe o UUID da meta. Use para detalhar o avanço de uma meta já listada.", dominio: "metas", categoria: "read", perfisPermitidos: EMPRESA_GERENTE, restricoes: ["ESCOPO_ATUAL"] },
  { nome: "crm_goals_ranking", versao: 1, descricao: "Consulta o ranking de metas por mês e equipe. Sem mes_referencia, devolve o ranking consolidado agrupado por equipe (cada item traz mes_referencia do ultimo mes da equipe) — para comparar meses use crm_performance_history ou informe mes_referencia. Aceita pagina/limite e devolve total/total_paginas quando paginado. Use para comparar desempenho entre equipes. Não altera metas.", dominio: "metas", categoria: "read", perfisPermitidos: EMPRESA_GERENTE, restricoes: ["ESCOPO_ATUAL"] },
  { nome: "crm_goal_create", versao: 1, descricao: "Cria uma meta semanal para uma equipe do PDV permitido. Exige equipe, indicador, alvo, semana e mês. Confirme o escopo antes de executar.", dominio: "metas", categoria: "write", perfisPermitidos: EMPRESA_GERENTE, restricoes: ["GERENTE_PROPRIO_PDV"] },
  { nome: "crm_goal_update", versao: 1, descricao: "Edita uma meta existente do PDV permitido. Informe o UUID da meta e ao menos um campo. Não altera o escopo da meta.", dominio: "metas", categoria: "write", perfisPermitidos: EMPRESA_GERENTE, restricoes: ["GERENTE_PROPRIO_PDV"] },
  { nome: "crm_goal_deactivate", versao: 1, descricao: "Desativa uma meta do PDV permitido. Informe o UUID da meta. Operação destrutiva: confirme antes de chamar.", dominio: "metas", categoria: "destructive", perfisPermitidos: EMPRESA_GERENTE, restricoes: ["GERENTE_PROPRIO_PDV"] },
  { nome: "crm_employees_list", versao: 1, descricao: "Lista funcionários visíveis com filtros de busca, status, cargo, PDV e paginação. Use para localizar pessoas antes de editar, inativar ou redistribuir. Não altera dados.", dominio: "equipe", categoria: "read", perfisPermitidos: EMPRESA_GERENTE, restricoes: ["CARGO_E_PDV"] },
  { nome: "crm_employee_create", versao: 1, descricao: "Cria um funcionário conforme cargo e PDV permitidos. Exige nome, e-mail, senha inicial, cargo e PDV. Confirme as permissões do perfil antes de executar.", dominio: "equipe", categoria: "write", perfisPermitidos: EMPRESA_GERENTE, restricoes: ["CARGO_E_PDV"] },
  { nome: "crm_employee_update", versao: 1, descricao: "Edita um funcionário existente. Informe o UUID e os dados cadastrais; a atualização é completa. Confirme cargo e PDV antes de executar.", dominio: "equipe", categoria: "write", perfisPermitidos: EMPRESA_GERENTE, restricoes: ["CARGO_E_PDV"] },
  { nome: "crm_employee_batch_update", versao: 1, descricao: "Atualiza vários funcionários em lote. Informe os UUIDs, a ação e os campos exigidos por ela. Use para ativar, inativar, alterar cargo ou PDV em massa.", dominio: "equipe", categoria: "write", perfisPermitidos: EMPRESA_GERENTE, restricoes: ["CARGO_E_PDV"] },
  { nome: "crm_employee_password_change", versao: 1, descricao: "Altera a senha de um funcionário. Exige o UUID e a nova senha. Operação sensível: confirme a identidade e a intenção antes de chamar.", dominio: "equipe", categoria: "sensitive", perfisPermitidos: EMPRESA_GERENTE, restricoes: ["CARGO_E_PDV"] },
  { nome: "crm_employee_inactivate", versao: 1, descricao: "Inativa um funcionário e reatribui seus leads a outro. Informe o UUID do funcionário e o UUID do destino. Operação destrutiva: confirme o destino antes.", dominio: "equipe", categoria: "destructive", perfisPermitidos: EMPRESA_GERENTE, restricoes: ["CARGO_E_PDV"] },
  { nome: "crm_pdvs_list", versao: 1, descricao: "Lista os PDVs no escopo atual. Aceita pagina/limite e devolve total/total_paginas quando paginado. Use para descobrir UUIDs antes de criar funcionários, metas ou redistribuir leads. Não altera dados.", dominio: "pdvs", categoria: "read", perfisPermitidos: TODOS, restricoes: ["ESCOPO_ATUAL"] },
  { nome: "crm_pdv_create", versao: 1, descricao: "Cria um PDV na empresa. Exige nome; a instância de WhatsApp é opcional. Disponível apenas para EMPRESA.", dominio: "pdvs", categoria: "write", perfisPermitidos: EMPRESA },
  { nome: "crm_pdv_update", versao: 1, descricao: "Edita nome ou instância de WhatsApp de um PDV. Informe o UUID e ao menos um campo. Disponível apenas para EMPRESA.", dominio: "pdvs", categoria: "write", perfisPermitidos: EMPRESA },
  { nome: "crm_pdv_delete", versao: 1, descricao: "Exclui um PDV da empresa. Informe o UUID do PDV. Operação destrutiva: confirme antes de chamar.", dominio: "pdvs", categoria: "destructive", perfisPermitidos: EMPRESA },
  { nome: "crm_products_list", versao: 1, descricao: "Lista os produtos do catálogo visíveis ao titular. Aceita pagina/limite e devolve total/total_paginas quando paginado. Use para descobrir UUIDs e layouts antes de anexar produtos a leads. Não altera dados.", dominio: "produtos", categoria: "read", perfisPermitidos: TODOS },
  { nome: "crm_product_get", versao: 1, descricao: "Obtém um produto do catálogo, incluindo o layout de campos. Informe o UUID do produto. Use antes de anexar ou editar valores de produto em um lead.", dominio: "produtos", categoria: "read", perfisPermitidos: TODOS },
  { nome: "crm_product_create", versao: 1, descricao: "Cria um produto no catálogo com nome, descrição, status e schema de layout. Use apenas para novos produtos. Confirme o layout antes de executar.", dominio: "produtos", categoria: "write", perfisPermitidos: EMPRESA_GERENTE },
  { nome: "crm_product_update", versao: 1, descricao: "Edita nome, descrição, status ou layout de um produto existente. Informe o UUID e ao menos um campo. Não altera vínculos já feitos em leads.", dominio: "produtos", categoria: "write", perfisPermitidos: EMPRESA_GERENTE },
  { nome: "crm_dashboard_summary", versao: 1, descricao: "Aceita periodo humanizado (ex.: ultimos 32 dias) alem de mensal/semanal/todo. Resume os indicadores do dashboard no período mensal, semanal ou total. Use para uma visão executiva; para detalhes use as tools específicas de leads e financeiro.", dominio: "dashboard", categoria: "read", perfisPermitidos: TODOS },
  { nome: "crm_document_upload", versao: 1, descricao: "Envia um documento PDF para um lead. Exige UUID do lead, nome do arquivo, MIME application/pdf e conteúdo base64 até 10MB. Confirme o destinatário antes de executar.", dominio: "documentos", categoria: "write", perfisPermitidos: TODOS, restricoes: ["SOMENTE_PDF_BASE64_MAX_10MB"] },
  { nome: "crm_performance_history", versao: 1, descricao: "Aceita periodo humanizado (ex.: ultimos 90 dias, este ano). Desempenho historico consolidado por mes (YYYY-MM) e, opcionalmente, por funcionario e/ou PDV: negócios criados, ganhos (por aprovação e por criação) com valor/volume, perdidos, abertos, parcelas pagas (valor e qtd) e ranking ao lado. Use para 'qual foi o melhor mês/ano', 'quem mais vendeu' e comparações entre períodos. Sem parametros, cobre todo o historico visivel do titular. Não altera dados.", dominio: "desempenho", categoria: "read", perfisPermitidos: TODOS },
  { nome: "crm_whatsapp_instances_list", versao: 1, descricao: "Lista as instancias de WhatsApp da empresa (nome, status, telefone/perfil quando houver). Somente leitura: nao conecta, nao envia e nao altera nada.", dominio: "whatsapp", categoria: "read", perfisPermitidos: EMPRESA_GERENTE, restricoes: ["ESCOPO_ATUAL"] },
  { nome: "crm_automations_list", versao: 1, descricao: "Lista as automacoes de WhatsApp (evento, status, horario, estagio destino, proxima execucao) com suas etapas. Somente leitura: nao cria, nao edita e nao dispara nada.", dominio: "whatsapp", categoria: "read", perfisPermitidos: EMPRESA_GERENTE, restricoes: ["ESCOPO_ATUAL"] },
  { nome: "crm_automation_schedules_list", versao: 1, descricao: "Lista os agendamentos das automacoes (pendentes, falhando, enviados) com filtros por status, lead e automacao. Aceita pagina/limite. Somente leitura: nao reagenda nem reenvia.", dominio: "whatsapp", categoria: "read", perfisPermitidos: EMPRESA_GERENTE, restricoes: ["ESCOPO_ATUAL"] },
  { nome: "crm_chat_conversations_list", versao: 1, descricao: "Lista conversas de WhatsApp recentes no escopo do titular (lead, ultima mensagem, nao lidas). Aceita busca, cursor paginas por limite e filtro de nao lidas. Somente leitura.", dominio: "whatsapp", categoria: "read", perfisPermitidos: TODOS },
  { nome: "crm_chat_messages_list", versao: 1, descricao: "Lista as mensagens de uma conversa de WhatsApp. Informe o UUID do lead. Somente leitura.", dominio: "whatsapp", categoria: "read", perfisPermitidos: TODOS },
  { nome: "crm_audit_history_list", versao: 1, descricao: "Lista o historico de auditoria das operacoes MCP (quem chamou qual tool, resultado, quando). Aceita filtros por tool, resultado e periodo, com pagina/limite. Somente leitura; escopo de empresa apenas para EMPRESA.", dominio: "auditoria", categoria: "read", perfisPermitidos: TODOS },
  { nome: "crm_agents_list", versao: 1, descricao: "Lista os agentes MCP visiveis (nome, tools habilitadas, autonomia, versao publicada). Somente leitura.", dominio: "admin", categoria: "read", perfisPermitidos: TODOS },
  { nome: "crm_premium_insights", versao: 1, descricao: "Analise premium consolidada: alertas inteligentes (lead parado/quente/alto valor) e metricas da empresa. Aceita pagina/limite sobre os alertas. Somente leitura.", dominio: "dashboard", categoria: "read", perfisPermitidos: TODOS },
  { nome: "crm_session_context", versao: 1, descricao: "Contexto da sessao/titular atual: quem esta chamando (perfil, PDV, empresa, premium liberado). Nao aceita parametros. Somente leitura.", dominio: "admin", categoria: "read", perfisPermitidos: TODOS },
  { nome: "crm_api_keys_list", versao: 1, descricao: "Lista metadados das chaves de API visiveis (nome, prefixo, estado, expiracao, ultimo uso) SEM o segredo. Somente leitura.", dominio: "admin", categoria: "read", perfisPermitidos: EMPRESA },
  { nome: "crm_movement_history_list", versao: 1, descricao: "Historico de movimentacoes registrado (mover/aprovar lead, pagar/cancelar/reabrir/atualizar parcela): quem, de->para, quando e origem. Aceita id_lead, id_parcela, tipo, periodo e pagina/limite. O historico comeca a ser registrado a partir da implantacao desta tool; eventos anteriores nao existem.", dominio: "historico", categoria: "read", perfisPermitidos: TODOS },
  { nome: "crm_backup_export", versao: 1, descricao: "Exporta um backup sanitizado da empresa e o disponibiliza como recurso temporário. Disponível apenas para EMPRESA. Operação sensível: confirme antes de executar.", dominio: "backup", categoria: "sensitive", perfisPermitidos: EMPRESA, restricoes: ["BACKUP_SANITIZADO_TEMPORARIO"] },
];

export function obterDefinicaoTool(nome: string): DefinicaoToolMcp | undefined {
  return CATALOGO_MCP.find((tool) => tool.nome === nome);
}

export function listarToolsParaPerfil(perfil: Perfil): DefinicaoToolMcp[] {
  return CATALOGO_MCP.filter((tool) => tool.perfisPermitidos.includes(perfil));
}
