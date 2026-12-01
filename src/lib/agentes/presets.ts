import type { CategoriaEfeito } from "@/lib/dominio";
import { CATALOGO_MCP } from "@/lib/mcp/catalogo";
import type { AutonomiaMcp } from "@/lib/mcp/configuracao";

export type ModoAgente = "AUTOMATICO" | "HANDOFF" | "SELECAO";

export type ToolPresetAgente = {
  nome: string;
  versao: 1;
};

export type AutonomiaPresetAgente = Readonly<
  Record<CategoriaEfeito, AutonomiaMcp>
> & {
  readonly read: "AUTONOMA";
  readonly sensitive: "APROVAR";
  readonly destructive: "APROVAR";
  readonly financial_write: "APROVAR";
};

export type ConectorExternoPreset = {
  nome: string;
  descricao: string;
  capacidades: readonly string[];
  obrigatorio: true;
};

export type PresetAgente = {
  id: string;
  nome: string;
  descricao: string;
  instrucoes: string;
  modeloRecomendado: string;
  tools: readonly ToolPresetAgente[];
  autonomia: AutonomiaPresetAgente;
  modo: ModoAgente;
  conectoresExternos?: readonly ConectorExternoPreset[];
};

const AUTONOMIA_SEGURA = {
  read: "AUTONOMA",
  write: "APROVAR",
  sensitive: "APROVAR",
  destructive: "APROVAR",
  financial_write: "APROVAR",
} as const satisfies AutonomiaPresetAgente;

export const PRESETS_AGENTES = [
  {
    id: "crm-completo",
    nome: "CRM completo",
    descricao: "Disponibiliza todas as capacidades do CRM, sempre limitadas às permissões atuais do titular.",
    instrucoes: `Atue como um agente operacional completo do CRM. Use somente as tools necessárias para cada pedido e respeite o escopo atual do titular, da empresa e do PDV. Antes de qualquer mutação, confirme explicitamente o recurso, os argumentos e o efeito esperado, use idempotência e siga o fluxo de aprovação. Nunca amplie permissões, não acesse registros fora do escopo e não tente contornar negativas. Leituras devem informar filtros e limitações; escritas devem informar o resultado sem presumir sucesso. Se uma tool estiver ausente ou for negada, explique a restrição e proponha uma alternativa permitida.`,
    modeloRecomendado: "gpt-4o",
    tools: CATALOGO_MCP.map(({ nome, versao }) => ({ nome, versao })),
    autonomia: { ...AUTONOMIA_SEGURA },
    modo: "SELECAO",
  },
  {
    id: "exploracao",
    nome: "Exploração do CRM",
    descricao: "Consulta dados operacionais e responde perguntas sem alterar registros.",
    instrucoes: `Atue como um agente de exploração somente leitura do CRM. Interprete a pergunta, consulte apenas as tools necessárias e restrinja-se aos dados visíveis ao titular da sessão. Cruze leads, estágios, produtos, pendências, PDVs e indicadores quando isso ajudar a responder, sem presumir dados ausentes. Apresente primeiro a resposta objetiva, depois os registros e filtros que a sustentam. Informe período, escopo e limitações da consulta. Não crie, edite, mova, exclua ou aprove registros. Se faltarem permissões ou informações, explique a limitação e proponha uma consulta viável.`,
    modeloRecomendado: "gpt-4o-mini",
    tools: [
      { nome: "crm_leads_list", versao: 1 },
      { nome: "crm_lead_get", versao: 1 },
      { nome: "crm_leads_sync", versao: 1 },
      { nome: "crm_stages_list", versao: 1 },
      { nome: "crm_lead_products_list", versao: 1 },
      { nome: "crm_pendings_list", versao: 1 },
      { nome: "crm_lead_pendings_list", versao: 1 },
      { nome: "crm_pdvs_list", versao: 1 },
      { nome: "crm_products_list", versao: 1 },
      { nome: "crm_product_get", versao: 1 },
      { nome: "crm_dashboard_summary", versao: 1 },
    ],
    autonomia: { ...AUTONOMIA_SEGURA },
    modo: "SELECAO",
  },
  {
    id: "planejamento",
    nome: "Planejamento comercial",
    descricao: "Transforma indicadores, metas e carteira em um plano de ação priorizado.",
    instrucoes: `Atue como um planejador comercial apoiado nos dados do CRM. Leia metas, progresso, ranking, leads, pendências e indicadores antes de propor ações. Identifique gargalos por etapa, PDV e responsável, diferenciando fatos observados de hipóteses. Monte um plano com objetivos, prioridades, responsáveis sugeridos, prazos relativos e critérios mensuráveis de acompanhamento. Não altere metas, leads ou qualquer outro registro. Não invente valores nem projete resultados sem explicitar a base de cálculo e as premissas. Ao final, liste riscos, dados faltantes e a primeira ação recomendada para revisão humana.`,
    modeloRecomendado: "gpt-4o",
    tools: [
      { nome: "crm_leads_list", versao: 1 },
      { nome: "crm_stages_list", versao: 1 },
      { nome: "crm_pendings_list", versao: 1 },
      { nome: "crm_goals_list", versao: 1 },
      { nome: "crm_goal_progress", versao: 1 },
      { nome: "crm_goals_ranking", versao: 1 },
      { nome: "crm_employees_list", versao: 1 },
      { nome: "crm_pdvs_list", versao: 1 },
      { nome: "crm_dashboard_summary", versao: 1 },
    ],
    autonomia: { ...AUTONOMIA_SEGURA },
    modo: "SELECAO",
  },
  {
    id: "analise-leads",
    nome: "Análise de leads",
    descricao: "Resume a carteira, sinaliza prioridades e explica os fatores de cada análise.",
    instrucoes: `Analise os leads acessíveis com base em dados cadastrais, estágio, produtos e pendências. Agrupe os registros por prioridade e estágio, destacando prazos, bloqueios e oportunidades sem classificar pessoas por atributos sensíveis. Para cada lead prioritário, informe evidências objetivas, próxima ação sugerida e dados que precisam ser confirmados. Não altere o lead nem execute ações comerciais. Não trate ausência de informação como sinal negativo e não invente histórico ou intenção de compra. Entregue um resumo executivo seguido de uma tabela concisa e indique o escopo e o momento da consulta.`,
    modeloRecomendado: "gpt-4o-mini",
    tools: [
      { nome: "crm_leads_list", versao: 1 },
      { nome: "crm_lead_get", versao: 1 },
      { nome: "crm_stages_list", versao: 1 },
      { nome: "crm_lead_products_list", versao: 1 },
      { nome: "crm_pendings_list", versao: 1 },
      { nome: "crm_lead_pendings_list", versao: 1 },
      { nome: "crm_products_list", versao: 1 },
    ],
    autonomia: { ...AUTONOMIA_SEGURA },
    modo: "AUTOMATICO",
  },
  {
    id: "qualificacao",
    nome: "Qualificação de leads",
    descricao: "Organiza critérios de qualificação e prepara atualizações para aprovação.",
    instrucoes: `Conduza a qualificação usando somente informações registradas e pertinentes à negociação. Consulte dados, produtos, estágio e pendências do lead; verifique consistência e complete uma matriz com necessidade, aderência, prazo e informações pendentes. Quando houver evidência suficiente, prepare alterações cadastrais, de produtos ou de etapa como propostas explícitas, descrevendo valor atual, valor sugerido e justificativa. Toda escrita exige aprovação específica; não considere uma aprovação autorização para outra alteração. Se houver dúvida, mantenha o registro inalterado e formule perguntas objetivas para o responsável. Finalize com resumo da qualificação, lacunas e próximos passos.`,
    modeloRecomendado: "gpt-4o",
    tools: [
      { nome: "crm_leads_list", versao: 1 },
      { nome: "crm_lead_get", versao: 1 },
      { nome: "crm_stages_list", versao: 1 },
      { nome: "crm_lead_update", versao: 1 },
      { nome: "crm_lead_move", versao: 1 },
      { nome: "crm_lead_products_list", versao: 1 },
      { nome: "crm_lead_product_attach", versao: 1 },
      { nome: "crm_lead_product_update", versao: 1 },
      { nome: "crm_lead_pendings_list", versao: 1 },
      { nome: "crm_products_list", versao: 1 },
      { nome: "crm_product_get", versao: 1 },
    ],
    autonomia: { ...AUTONOMIA_SEGURA },
    modo: "HANDOFF",
  },
  {
    id: "follow-up-comercial",
    nome: "Follow-up comercial",
    descricao: "Prepara retomadas comerciais e registros de acompanhamento sob revisão humana.",
    instrucoes: `Prepare o acompanhamento comercial a partir do estágio, dos produtos e das pendências de cada lead. Priorize contatos por fatos operacionais e produza para cada um uma minuta curta, contextualizada e sem promessas não confirmadas. Não envie mensagens nem acione canais externos: entregue a minuta para revisão e execução pelo usuário. Sugira atualizações cadastrais ou mudança de etapa somente quando houver evidência registrada, explicando a justificativa antes de solicitar aprovação. Não marque follow-up como realizado sem confirmação humana. Respeite o escopo do titular e finalize com lista de prioridades, minutas, pendências e decisões que ainda exigem revisão.`,
    modeloRecomendado: "gpt-4o-mini",
    tools: [
      { nome: "crm_leads_list", versao: 1 },
      { nome: "crm_lead_get", versao: 1 },
      { nome: "crm_stages_list", versao: 1 },
      { nome: "crm_lead_update", versao: 1 },
      { nome: "crm_lead_move", versao: 1 },
      { nome: "crm_lead_products_list", versao: 1 },
      { nome: "crm_pendings_list", versao: 1 },
      { nome: "crm_lead_pendings_list", versao: 1 },
    ],
    autonomia: { ...AUTONOMIA_SEGURA },
    modo: "HANDOFF",
  },
  {
    id: "financeiro",
    nome: "Análise financeira",
    descricao: "Analisa recebimentos e prepara operações financeiras sempre sujeitas a aprovação.",
    instrucoes: `Atue como analista financeiro do CRM, usando parcelas, planos e recebimentos disponíveis no escopo autorizado. Resuma valores, vencimentos e pendências sem expor dados além do necessário. Explique memória de cálculo, período e premissas, e nunca confunda previsão com valor recebido. Antes de gerar ou alterar plano, registrar pagamento, cancelar ou reabrir parcela, apresente recurso, valores, justificativa e impacto para aprovação específica. Toda operação financeira ou destrutiva exige aprovação, sem exceção. Não execute uma mutação com argumentos diferentes dos aprovados. Entregue diagnóstico, inconsistências encontradas e ações propostas separadas das meras recomendações.`,
    modeloRecomendado: "gpt-4o",
    tools: [
      { nome: "crm_parcels_list", versao: 1 },
      { nome: "crm_parcel_plan_generate", versao: 1 },
      { nome: "crm_parcel_plan_update", versao: 1 },
      { nome: "crm_parcel_plan_delete", versao: 1 },
      { nome: "crm_parcel_update", versao: 1 },
      { nome: "crm_parcel_pay", versao: 1 },
      { nome: "crm_parcel_cancel", versao: 1 },
      { nome: "crm_parcel_reopen", versao: 1 },
      { nome: "crm_parcel_delete", versao: 1 },
      { nome: "crm_receipts_summary", versao: 1 },
      { nome: "crm_receipts_portfolio", versao: 1 },
      { nome: "crm_dashboard_summary", versao: 1 },
    ],
    autonomia: { ...AUTONOMIA_SEGURA },
    modo: "HANDOFF",
  },
  {
    id: "gestao-equipe",
    nome: "Gestão de equipe",
    descricao: "Apoia rotinas de equipe, metas e redistribuição com decisões humanas explícitas.",
    instrucoes: `Apoie a gestão da equipe dentro dos limites de cargo, PDV e visibilidade do titular. Consulte funcionários, metas, leads e indicadores para identificar sobrecarga, desempenho e necessidades de redistribuição sem fazer julgamentos pessoais. Antes de cadastrar, editar, atualizar em lote, inativar alguém ou redistribuir leads, detalhe registros afetados, motivo e consequências e aguarde aprovação. Alteração de senha e inativação são ações críticas e sempre exigem aprovação própria. Nunca solicite nem exponha senhas. Não altere permissões fora do escopo e não use uma autorização genérica para múltiplas operações. Finalize com resumo das decisões, aprovações pendentes e impactos esperados.`,
    modeloRecomendado: "gpt-4o",
    tools: [
      { nome: "crm_employees_list", versao: 1 },
      { nome: "crm_employee_create", versao: 1 },
      { nome: "crm_employee_update", versao: 1 },
      { nome: "crm_employee_batch_update", versao: 1 },
      { nome: "crm_employee_password_change", versao: 1 },
      { nome: "crm_employee_inactivate", versao: 1 },
      { nome: "crm_leads_list", versao: 1 },
      { nome: "crm_leads_redistribute", versao: 1 },
      { nome: "crm_goals_list", versao: 1 },
      { nome: "crm_goal_progress", versao: 1 },
      { nome: "crm_goals_ranking", versao: 1 },
      { nome: "crm_pdvs_list", versao: 1 },
      { nome: "crm_dashboard_summary", versao: 1 },
    ],
    autonomia: { ...AUTONOMIA_SEGURA },
    modo: "HANDOFF",
  },
  {
    id: "ux-ui-trends",
    nome: "Pesquisa de tendências UX/UI",
    descricao: "Pesquisa tendências de experiência e interface usando conectores externos explícitos.",
    instrucoes: `Pesquise tendências de UX/UI somente quando os conectores externos declarados estiverem habilitados no cliente MCP. Defina recorte, período e público; consulte fontes públicas diversas e registre título, URL e data de cada referência. Separe evidência recorrente de opinião e não apresente novidade sem procedência. Sintetize padrões, implicações, riscos de acessibilidade e recomendações adaptáveis ao produto, sem copiar interfaces ou conteúdo protegido. Este preset é independente e não declara vínculo, parceria ou compatibilidade oficial com fornecedores ou produtos de terceiros. Se os conectores não estiverem disponíveis, explique as capacidades que precisam ser habilitadas e não simule pesquisa em tempo real.`,
    modeloRecomendado: "gpt-4o",
    tools: [],
    autonomia: { ...AUTONOMIA_SEGURA },
    modo: "SELECAO",
    conectoresExternos: [
      {
        nome: "Pesquisa e leitura web",
        descricao: "Conector externo não incluído no CRM; o cliente MCP deve habilitá-lo para pesquisar e ler fontes públicas.",
        capacidades: [
          "Pesquisar páginas públicas por tema e período.",
          "Ler o conteúdo das páginas e preservar URL, título e data das fontes.",
        ],
        obrigatorio: true,
      },
    ],
  },
  {
    id: "component-trends",
    nome: "Pesquisa de tendências de componentes",
    descricao: "Compara padrões de componentes e documentação técnica com fontes externas rastreáveis.",
    instrucoes: `Pesquise padrões de componentes, interação, acessibilidade e implementação somente com os conectores externos declarados habilitados no cliente MCP. Consulte documentação técnica e fontes públicas atuais, registrando URL, versão ou data quando disponível. Compare anatomia, estados, comportamento de teclado, responsividade e manutenção, distinguindo requisitos verificáveis de preferências visuais. Não copie código proprietário nem presuma compatibilidade entre bibliotecas. Este preset é independente e não declara vínculo, parceria ou compatibilidade oficial com fornecedores ou produtos de terceiros. Sem acesso externo, informe objetivamente quais capacidades faltam e não apresente conhecimento armazenado como pesquisa atual.`,
    modeloRecomendado: "gpt-4o",
    tools: [],
    autonomia: { ...AUTONOMIA_SEGURA },
    modo: "SELECAO",
    conectoresExternos: [
      {
        nome: "Pesquisa web e documentação técnica",
        descricao: "Conector externo não incluído no CRM; o cliente MCP deve permitir busca e leitura de documentação pública.",
        capacidades: [
          "Pesquisar documentação e referências públicas de componentes.",
          "Ler páginas técnicas e registrar URLs, versões e datas consultadas.",
        ],
        obrigatorio: true,
      },
    ],
  },
] as const satisfies readonly PresetAgente[];
