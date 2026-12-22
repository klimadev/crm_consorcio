import { z } from "zod";
import { normalizarTextoParaBusca } from "@/lib/busca";
import { normalizarTelefoneParaWhatsapp } from "@/lib/phone";
import { parseHorarioTexto, MENSAGENS_ERRO } from "@/lib/parse-horario-texto";

// ============================================
// Constantes de Status de Automação
// ============================================

export const STATUS_AUTOMACAO = {
  ATIVA: "ATIVA",
  INATIVA: "INATIVA",
  ERRO_CONFIG: "ERRO_CONFIG",
  ERRO_JOB: "ERRO_JOB",
} as const;

export type StatusAutomacao = typeof STATUS_AUTOMACAO[keyof typeof STATUS_AUTOMACAO];

export const STATUS_JOB = {
  SCHEDULED: "SCHEDULED",
  NOT_SCHEDULED: "NOT_SCHEDULED",
  DELETED: "DELETED",
  FAILED: "FAILED",
} as const;

export type StatusJob = typeof STATUS_JOB[keyof typeof STATUS_JOB];

// ============================================
// Validação de Horário Textual
// ============================================

/**
 * Schema Zod para validar horário textual com parse automático.
 * Aceita formatos flexíveis: "9h", "09:30", "21h05", etc.
 */
export const esquemaHorarioTexto = z
  .string()
  .trim()
  .min(1, MENSAGENS_ERRO.HORARIO_VAZIO)
  .max(20, MENSAGENS_ERRO.HORARIO_MUITO_LONGO)
  .refine(
    (val) => {
      const result = parseHorarioTexto(val);
      return result.ok;
    },
    {
      message: MENSAGENS_ERRO.HORARIO_FORMATO_INVALIDO,
    }
  );

type HorarioTextoRaw = z.infer<typeof esquemaHorarioTexto>;

/**
 * Converte horário textual para formato normalizado HH:mm.
 * Retorna null se inválido.
 */
export function normalizarHorarioSchema(val: HorarioTextoRaw): string | null {
  const result = parseHorarioTexto(val);
  return result.ok ? result.normalized : null;
}

export type HorarioTexto = string;

export const esquemaLogin = z.object({
  email: z.string().trim().email("E-mail invalido."),
  senha: z.string().min(1, "Senha obrigatoria."),
});

export const esquemaCadastroEmpresa = z.object({
  nome: z.string().trim().min(2, "Nome da empresa deve ter ao menos 2 caracteres."),
  email: z.string().trim().email("E-mail invalido."),
  senha: z.string().min(6, "Senha precisa ter ao menos 6 caracteres."),
});

export const esquemaCriarLead = z.object({
  nome: z.string().trim().min(2, "Nome do lead deve ter ao menos 2 caracteres.").max(200, "Nome do lead muito longo.").describe("Nome completo do lead."),
  telefone: z
    .string()
    .trim()
    .refine((valor) => valor.replace(/\D/g, "").length >= 10, "Telefone invalido.")
    .describe("Telefone do lead com DDD. Apenas os dígitos são considerados."),
  valor_consorcio: z.number().positive("Valor do consorcio deve ser maior que zero.").describe("Valor do consórcio em reais."),
  id_estagio: z.string().min(1, "Estagio invalido.").describe("UUID do estágio inicial do funil."),
  id_funcionario: z.string().min(1, "Funcionario invalido.").describe("UUID do funcionário responsável pelo lead."),
}).strict();

export const TIPOS_CAMPO_PRODUTO = [
  "texto",
  "textarea",
  "numero",
  "moeda",
  "telefone",
  "boolean",
  "select",
  "data",
  "imagem",
] as const;

export const esquemaOpcaoCampoProduto = z.object({
  label: z.string().trim().min(1, "Label da opcao obrigatorio.").max(120, "Label da opcao muito longo.").describe("Texto exibido para a opção."),
  value: z.string().trim().min(1, "Valor da opcao obrigatorio.").max(120, "Valor da opcao muito longo.").describe("Valor usado quando a opção é selecionada."),
}).strict();

export const esquemaCampoProduto = z.object({
  id: z.string().trim().min(1, "Identificador do campo obrigatorio.").max(80, "Identificador do campo muito longo.").describe("Identificador único do campo no layout."),
  tipo: z.enum(TIPOS_CAMPO_PRODUTO, { message: "Tipo de campo invalido." }).describe("Tipo do campo."),
  label: z.string().trim().min(1, "Nome do campo obrigatorio.").max(120, "Nome do campo muito longo.").describe("Rótulo exibido no formulário."),
  obrigatorio: z.boolean().default(false).describe("Indica se o campo é obrigatório."),
  placeholder: z.string().trim().max(120, "Placeholder muito longo.").optional().describe("Texto de exemplo exibido vazio."),
  ajuda: z.string().trim().max(240, "Texto de ajuda muito longo.").optional().describe("Texto auxiliar exibido abaixo do campo."),
  opcoes: z.array(esquemaOpcaoCampoProduto).max(50, "Maximo de 50 opcoes.").optional().describe("Opções disponíveis para campos do tipo select."),
  largura: z.enum(["sm", "md", "lg", "full"], { message: "Largura invalida." }).default("full").describe("Largura do campo no formulário."),
  visivelNoResumo: z.boolean().default(true).describe("Indica se o campo aparece no resumo do produto."),
  ordem: z.number().int().min(0, "Ordem invalida.").describe("Posição do campo no layout."),
}).strict().superRefine((campo, ctx) => {
  if (campo.tipo === "select" && (!campo.opcoes || campo.opcoes.length === 0)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["opcoes"],
      message: "Campos do tipo select exigem ao menos uma opcao.",
    });
  }
});

export const esquemaSchemaLayoutProduto = z.object({
  versao: z.number().int().min(1).default(1).describe("Versão do layout do produto."),
  campos: z.array(esquemaCampoProduto).max(50, "Maximo de 50 campos por produto.").describe("Campos que compõem o formulário do produto."),
}).strict();

export const esquemaCriarProduto = z.object({
  nome: z.string().trim().min(2, "Nome do produto deve ter ao menos 2 caracteres.").max(120, "Nome do produto muito longo.").describe("Nome comercial do produto."),
  descricao: z.string().trim().max(1000, "Descricao muito longa.").optional().nullable().describe("Descrição opcional do produto."),
  ativo: z.boolean().optional().describe("Define se o produto pode ser usado em novos leads."),
  schema_layout: esquemaSchemaLayoutProduto.describe("Layout dinâmico dos dados do produto."),
}).strict();

export const esquemaAtualizarProduto = z.object({
  nome: z.string().trim().min(2, "Nome do produto deve ter ao menos 2 caracteres.").max(120, "Nome do produto muito longo.").optional().describe("Nome comercial do produto."),
  descricao: z.string().trim().max(1000, "Descricao muito longa.").optional().nullable().describe("Descrição opcional do produto."),
  ativo: z.boolean().optional().describe("Define se o produto pode ser usado em novos leads."),
  schema_layout: esquemaSchemaLayoutProduto.optional().describe("Layout dinâmico dos dados do produto."),
}).strict().refine((dados) => (
  dados.nome !== undefined ||
  dados.descricao !== undefined ||
  dados.ativo !== undefined ||
  dados.schema_layout !== undefined
), {
  message: "Informe ao menos um campo para atualizar.",
});

export const esquemaValorCampoProduto = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z.array(z.string()),
]);

export const esquemaValoresProduto = z.record(z.string(), esquemaValorCampoProduto);

export const esquemaAnexarProdutoLead = z.object({
  id_produto: z.string().min(1, "Produto invalido.").describe("UUID do produto do catálogo."),
  valores_layout: esquemaValoresProduto.describe("Valores preenchidos conforme o layout do produto."),
  observacoes: z.string().trim().max(1000, "Observacoes muito longas.").optional().nullable().describe("Observações livres sobre o produto no lead."),
}).strict();

export const esquemaAtualizarProdutoLead = z.object({
  valores_layout: esquemaValoresProduto.optional().describe("Valores preenchidos conforme o layout do produto."),
  observacoes: z.string().trim().max(1000, "Observacoes muito longas.").optional().nullable().describe("Observações livres sobre o produto no lead."),
}).strict().refine((dados) => dados.valores_layout !== undefined || dados.observacoes !== undefined, {
  message: "Informe ao menos um campo para atualizar.",
});

export const esquemaCriarPdv = z.object({
  nome: z.string().trim().min(1, "Nome do PDV e obrigatorio.").max(120, "Nome do PDV muito longo.").describe("Nome do ponto de venda."),
  id_whatsapp_instancia: z.string().min(1, "Instancia invalida.").optional().describe("UUID da instância de WhatsApp vinculada, se houver."),
}).strict();

export const esquemaCriarWhatsappInstancia = z.object({
  nome: z.string().trim().min(3, "Nome da instancia precisa ter pelo menos 3 caracteres."),
});

export const esquemaAtualizarWhatsappInstancia = z.object({
  nome: z.string().trim().min(3, "Nome da instancia precisa ter pelo menos 3 caracteres."),
});

export const esquemaReconectarWhatsappInstancia = z.object({
  forcarQrCode: z.boolean().optional(),
});

export const esquemaExportarWhatsapp = z.object({
  instanceIds: z.array(z.string().uuid()).min(1, "Selecione pelo menos uma instancia."),
  chatLimit: z.number().int().min(1).max(1000),
  messagesPerChat: z.number().int().min(1).max(100),
});

export const esquemaAtualizarPdv = z.object({
  nome: z.string().trim().min(1, "Nome do PDV e obrigatorio.").max(120, "Nome do PDV muito longo.").optional().describe("Nome do ponto de venda."),
  id_whatsapp_instancia: z
    .union([z.string().min(1, "Instancia invalida."), z.null()])
    .optional()
    .describe("UUID da instância de WhatsApp vinculada; use null para desvincular."),
}).strict().refine((dados) => dados.nome !== undefined || dados.id_whatsapp_instancia !== undefined, {
  message: "Informe ao menos um campo para atualizar.",
});

export const esquemaMoverLead = z.object({
  id_estagio: z.preprocess(
    (valor) => (typeof valor === "string" ? valor : ""),
    z.string().min(1, "Destino obrigatorio."),
  ).describe("UUID do estágio de destino."),
  motivo_perda: z.string().trim().max(1000, "Motivo da perda muito longo.").optional().describe("Motivo obrigatório ao mover para um estágio de perda."),
}).strict();

export const esquemaAprovarLead = z.object({
  data_aprovacao: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Data de aprovacao invalida. Use o formato YYYY-MM-DD.")
    .optional()
    .describe("Data da aprovação em YYYY-MM-DD; não pode estar no futuro."),
  gestor_id: z.string().min(1, "Gestor invalido.").optional().nullable().describe("UUID do gestor que aprovou o lead."),
  consultor_id: z.string().min(1, "Consultor invalido.").optional().nullable().describe("UUID do consultor responsável pela aprovação."),
}).strict().superRefine((dados, ctx) => {
  if (!dados.data_aprovacao) return;

  const dataAprovacao = new Date(`${dados.data_aprovacao}T12:00:00.000Z`);
  if (Number.isNaN(dataAprovacao.getTime())) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["data_aprovacao"],
      message: "Data de aprovacao invalida.",
    });
    return;
  }

  const hoje = new Date();
  hoje.setHours(23, 59, 59, 999);
  if (dataAprovacao.getTime() > hoje.getTime()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["data_aprovacao"],
      message: "Data de aprovacao nao pode estar no futuro.",
    });
  }
});

export const esquemaRedistribuirLeadsEmAtendimento = z.object({
  modo: z.enum(["indefinidos", "parados"]).default("indefinidos").describe("Critério dos leads a redistribuir."),
  limite: z.coerce.number().int().min(1, "Limite minimo de 1 lead.").max(500, "Limite maximo de 500 leads por execucao.").optional().describe("Quantidade máxima de leads processados."),
  id_pdv: z.string().min(1, "PDV invalido.").optional().describe("Restringe a redistribuição a um PDV."),
}).strict();

export const esquemaAtualizarLead = z
  .object({
    nome: z.string().trim().min(2, "Nome deve ter pelo menos 2 caracteres.").max(200, "Nome muito longo.").optional().describe("Nome completo do lead."),
    observacoes: z.string().trim().max(5000, "Observacoes muito longas.").nullable().optional().describe("Observações livres sobre o lead."),
    telefone: z
      .string()
      .trim()
      .refine((valor) => valor.replace(/\D/g, "").length >= 10, "Telefone invalido.")
      .optional()
      .describe("Telefone do lead com DDD."),
    valor_consorcio: z.union([z.number().min(0, "Valor do consorcio não pode ser negativo."), z.null()]).optional().describe("Valor do consórcio em reais; null limpa o valor."),
    motivo_perda: z.string().trim().max(1000, "Motivo da perda muito longo.").nullable().optional().describe("Motivo da perda do lead."),
    documento_aprovacao_url: z
      .string()
      .trim()
      .refine(
        (valor) => {
          const caminhoUpload = /^\/uploads\/[A-Za-z0-9_-]+\.pdf$/i;
          if (caminhoUpload.test(valor)) return true;
          try {
            const url = new URL(valor);
            return (url.protocol === "https:" || url.protocol === "http:") && url.pathname.toLowerCase().endsWith(".pdf");
          } catch {
            return false;
          }
        },
        "URL do documento invalida.",
      )
      .nullable()
      .optional()
      .describe("URL do PDF de aprovação: caminho local /uploads/<nome>.pdf ou link http(s) terminando em .pdf."),
    id_funcionario: z.string().min(1, "Funcionario invalido.").optional().describe("UUID do funcionário responsável."),
    data_venda: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Data de venda invalida. Use o formato YYYY-MM-DD.")
      .optional()
      .describe("Data da venda em YYYY-MM-DD."),
  })
  .strict()
  .superRefine((dados, ctx) => {
    if (!dados.data_venda) return;

    const dataVenda = new Date(`${dados.data_venda}T12:00:00.000Z`);
    if (Number.isNaN(dataVenda.getTime())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["data_venda"],
        message: "Data de venda invalida.",
      });
      return;
    }

    const hoje = new Date();
    hoje.setHours(23, 59, 59, 999);
    if (dataVenda.getTime() > hoje.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["data_venda"],
        message: "Data de venda nao pode estar no futuro.",
      });
    }
  })
  .refine(
    (dados) =>
      dados.observacoes !== undefined ||
      dados.telefone !== undefined ||
      dados.valor_consorcio !== undefined ||
      dados.motivo_perda !== undefined ||
      dados.documento_aprovacao_url !== undefined ||
      dados.id_funcionario !== undefined ||
      dados.data_venda !== undefined,
    {
      message: "Informe ao menos um campo para atualizar.",
    },
  );

export const EVENTOS_AUTOMACAO_WHATSAPP = ["LEAD_STAGE_CHANGED", "LEAD_FOLLOW_UP"] as const;
export const TIPOS_DESTINO_AUTOMACAO_WHATSAPP = ["FIXO", "LEAD_TELEFONE"] as const;

const esquemaEtapaFollowUp = z.object({
  ordem: z.coerce.number().int().min(1, "Ordem da etapa invalida.").max(50, "Maximo de 50 etapas."),
  delay_minutos: z
    .coerce
    .number()
    .int()
    .min(1, "Delay deve ser de no minimo 1 minuto.")
    .max(60 * 24 * 30, "Delay maximo de 30 dias por etapa."),
  mensagem_template: z
    .string()
    .trim()
    .min(5, "Mensagem da etapa muito curta.")
    .max(1000, "Mensagem da etapa muito longa."),
});

export const esquemaCriarAutomacaoWhatsapp = z.object({
  id_whatsapp_instancia: z.string().trim().min(1, "Instancia obrigatoria."),
  evento: z.enum(EVENTOS_AUTOMACAO_WHATSAPP, { message: "Evento invalido." }),
  id_estagio_destino: z.string().trim().optional(),
  tipo_destino: z.enum(TIPOS_DESTINO_AUTOMACAO_WHATSAPP).default("FIXO"),
  telefone_destino: z.string().trim().optional(),
  mensagem: z.string().trim().optional(),
  horario_texto: z.string().trim().max(20, "Horario muito longo.").optional(), // Novo campo de horário textual
  etapas: z.array(esquemaEtapaFollowUp).max(50, "Maximo de 50 etapas.").optional(),
  ativo: z.boolean().optional(),
}).superRefine((dados, ctx) => {
  // Validação de horário textual se fornecido
  if (dados.horario_texto && dados.horario_texto.trim().length > 0) {
    const result = parseHorarioTexto(dados.horario_texto);
    if (!result.ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["horario_texto"],
        message: result.message,
      });
    }
  }
  if (dados.tipo_destino === "FIXO") {
    const telefone = dados.telefone_destino ?? "";
    const normalizado = normalizarTelefoneParaWhatsapp(telefone);
    if (!normalizado.valido) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["telefone_destino"],
        message: "Telefone destino invalido para WhatsApp (use DDI+DDD+numero).",
      });
    }
  }

  if (dados.evento === "LEAD_STAGE_CHANGED") {
    const mensagem = dados.mensagem?.trim() ?? "";
    if (mensagem.length < 5) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["mensagem"],
        message: "Mensagem muito curta.",
      });
    }
  }

  if (dados.evento === "LEAD_FOLLOW_UP") {
    if (!dados.etapas?.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["etapas"],
        message: "Defina ao menos 1 etapa de follow-up.",
      });
      return;
    }

    const ordens = new Set<number>();
    for (const etapa of dados.etapas) {
      if (ordens.has(etapa.ordem)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["etapas"],
          message: "As ordens das etapas nao podem repetir.",
        });
        break;
      }
      ordens.add(etapa.ordem);
    }
  }
});

// Schema para atualização de automação
export const esquemaAtualizarAutomacaoWhatsapp = z.object({
  id_whatsapp_instancia: z.string().trim().min(1, "Instancia obrigatoria.").optional(),
  evento: z.enum(EVENTOS_AUTOMACAO_WHATSAPP, { message: "Evento invalido." }).optional(),
  id_estagio_destino: z.string().trim().optional().nullable(),
  tipo_destino: z.enum(TIPOS_DESTINO_AUTOMACAO_WHATSAPP).optional(),
  telefone_destino: z.string().trim().optional().nullable(),
  mensagem: z.string().trim().optional().nullable(),
  horario_texto: z.string().trim().max(20, "Horario muito longo.").optional(), // Novo campo de horário textual
  ativo: z.boolean().optional(),
  etapas: z.array(esquemaEtapaFollowUp).max(50, "Maximo de 50 etapas.").optional(),
}).superRefine((dados, ctx) => {
  // Validação de horário textual se fornecido
  if (dados.horario_texto && dados.horario_texto.trim().length > 0) {
    const result = parseHorarioTexto(dados.horario_texto);
    if (!result.ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["horario_texto"],
        message: result.message,
      });
    }
  }

  if (dados.tipo_destino === "FIXO" && dados.telefone_destino) {
    const normalizado = normalizarTelefoneParaWhatsapp(dados.telefone_destino);
    if (!normalizado.valido) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["telefone_destino"],
        message: "Telefone destino invalido para WhatsApp (use DDI+DDD+numero).",
      });
    }
  }

  if (dados.evento === "LEAD_STAGE_CHANGED") {
    const mensagem = dados.mensagem?.trim() ?? "";
    if (mensagem.length > 0 && mensagem.length < 5) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["mensagem"],
        message: "Mensagem muito curta.",
      });
    }
  }

  if (dados.evento === "LEAD_FOLLOW_UP" && dados.etapas !== undefined) {
    if (!dados.etapas.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["etapas"],
        message: "Defina ao menos 1 etapa de follow-up.",
      });
      return;
    }

    const ordens = new Set<number>();
    for (const etapa of dados.etapas) {
      if (ordens.has(etapa.ordem)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["etapas"],
          message: "As ordens das etapas nao podem repetir.",
        });
        break;
      }
      ordens.add(etapa.ordem);
    }
  }
});

// Tipos de pendência AUTOMÁTICA - detectadas pelo sistema
export const TIPOS_PENDENCIA = [
  "SEM_RESPOSTA",                  // Lead sem resposta há X dias
  "CARTA_CREDITO_PENDENTE",        // Aguardando aprovação da empresa
  "DOCUMENTOS_PENDENTES",         // Precisa de documentos do cliente
  "QUEDA_RESERVA",                 // Reserva expirada
  "ALTO_VALOR",                    // Valor alto que precisa aprovação
  "DOCUMENTO_APROVACAO_PENDENTE", // Documento de aprovação não anexado
  "APROVACAO_GERENCIA_PENDENTE",  // Documento anexado mas aguardando analise da EMPRESA
  "ESTAGIO_PARADO",                // Lead parado em um estágio há muito tempo
  "PLANO_PAGAMENTO_PENDENTE",     // Lead GANHO/FECHADO sem plano de pagamento
] as const;

export type TipoPendencia = (typeof TIPOS_PENDENCIA)[number];

export const LABELS_PENDENCIA: Record<TipoPendencia, string> = {
  SEM_RESPOSTA: "Sem Resposta",
  CARTA_CREDITO_PENDENTE: "Carta de Crédito Pendente",
  DOCUMENTOS_PENDENTES: "Documentos Pendentes",
  QUEDA_RESERVA: "Queda de Reserva",
  ALTO_VALOR: "Alto Valor - Aprovação Necessária",
  DOCUMENTO_APROVACAO_PENDENTE: "Documento de Aprovação (PDF/Link) Pendente",
  APROVACAO_GERENCIA_PENDENTE: "Pendência de Análise da EMPRESA",
  ESTAGIO_PARADO: "Lead Parado no Estágio",
  PLANO_PAGAMENTO_PENDENTE: "Plano de Pagamento Pendente",
};

// Dias sem resposta para considerar como pendência
export const DIAS_SEM_RESPOSTA_PENDENCIA = 7;

// Dias sem mudança de estágio para considerar como pendência (exceto GANHO/PERDIDO)
export const DIAS_ESTAGIO_PARADO = 14;

// Valor mínimo para considerar como alto valor (R$ 500.000)
export const VALOR_MINIMO_ALTO_VALOR = 500000;

export const esquemaAtualizarPendencia = z.object({
  documento_url: z.string().url().optional().nullable(),
  resolvida: z.boolean().optional(),
});

export const esquemaGerarParcelas = z.object({
  id_lead: z.string().min(1, "Lead invalido.").describe("UUID do lead dono do plano."),
  valor_parcela: z.number().positive("Valor da parcela deve ser maior que zero.").max(1_000_000_000, "Valor da parcela muito alto.").describe("Valor de cada parcela em reais."),
  quantidade_parcelas: z.number().int().min(1, "Quantidade mínima de 1 parcela.").max(120, "Quantidade máxima de 120 parcelas.").describe("Número total de parcelas."),
  data_primeiro_vencimento: z
    .string()
    .trim()
    .min(1, "Data do primeiro vencimento obrigatória.")
    .refine((valor) => !Number.isNaN(new Date(valor).getTime()), "Data do primeiro vencimento inválida.")
    .describe("Data do primeiro vencimento em YYYY-MM-DD."),
}).strict();

export const esquemaPagarParcela = z.object({
  data_pagamento: z
    .string()
    .trim()
    .min(1, "Data de pagamento obrigatória.")
    .refine((valor) => !Number.isNaN(new Date(valor).getTime()), "Data de pagamento inválida.")
    .describe("Data efetiva do pagamento em YYYY-MM-DD."),
}).strict();

export const esquemaAtualizarParcela = z
  .object({
    valor: z.number().positive("Valor da parcela deve ser maior que zero.").max(1_000_000_000, "Valor da parcela muito alto.").optional().describe("Novo valor da parcela em reais."),
    data_vencimento: z
      .string()
      .trim()
      .refine((valor) => !valor || !Number.isNaN(new Date(valor).getTime()), "Data de vencimento inválida.")
      .optional()
      .describe("Nova data de vencimento em YYYY-MM-DD."),
    data_pagamento: z
      .union([
        z
          .string()
          .trim()
          .min(1, "Data de pagamento obrigatória.")
          .refine((valor) => !Number.isNaN(new Date(valor).getTime()), "Data de pagamento inválida."),
        z.null(),
      ])
      .optional()
      .describe("Data de pagamento em YYYY-MM-DD; null remove o pagamento."),
    observacao_cobranca: z
      .union([z.string().trim().max(500, "Observação muito longa."), z.null()])
      .optional()
      .describe("Observação de cobrança; null limpa a observação."),
    status: z.enum(["AGUARDANDO", "ATRASADA", "PAGA"]).optional().describe("Status financeiro da parcela."),
  })
  .strict()
  .refine(
    (dados) =>
      dados.valor !== undefined ||
      dados.data_vencimento !== undefined ||
      dados.data_pagamento !== undefined ||
      dados.status !== undefined ||
      dados.observacao_cobranca !== undefined,
    {
      message: "Informe ao menos um campo para atualizar.",
    },
  )
  .superRefine((dados, ctx) => {
    if (dados.status === "PAGA" && dados.data_pagamento === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["data_pagamento"],
        message: "Informe a data de pagamento ao marcar a parcela como paga.",
      });
    }

    if (
      (dados.status === "AGUARDANDO" || dados.status === "ATRASADA") &&
      dados.data_pagamento !== undefined &&
      dados.data_pagamento !== null
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["data_pagamento"],
        message: "Parcela não paga não pode manter data de pagamento.",
      });
    }
  });

export const esquemaCancelarParcela = z.object({
  modo: z.enum(["PONTUAL", "SUBSEQUENTES"]).describe("PONTUAL cancela só esta parcela; SUBSEQUENTES cancela esta e as futuras."),
  motivo: z.string().trim().max(500, "Motivo muito longo.").optional().describe("Motivo do cancelamento."),
  data_cancelamento: z.string().datetime().optional().describe("Data e hora do cancelamento em ISO 8601."),
}).strict();

export const esquemaReabrirParcela = z.object({}).strict();

export const esquemaListarRecebimentos = z.object({
  busca: z.string().trim().max(200, "Busca muito longa.").optional().describe("Busca textual por lead ou cliente."),
  periodo: z.string().trim().max(80).optional().describe('Periodo humanizado resolvido no servidor (ex.: "ultimos 30 dias", "este mes"). Prevalece sobre data_inicial/data_final.'),
  data_inicial: z.string().trim().max(40).optional().describe("Data inicial do filtro em YYYY-MM-DD."),
  data_final: z.string().trim().max(40).optional().describe("Data final do filtro em YYYY-MM-DD."),
  id_pdv: z.string().min(1, "PDV invalido.").optional().describe("Restringe a um PDV."),
  id_funcionario: z.string().min(1, "Funcionario invalido.").optional().describe("Restringe a um funcionário."),
  aba: z.enum(["a_vencer", "em_atraso", "inadimplencia"]).optional().describe("Aba de cobranca; ausente preserva o comportamento atual."),
  situacao: z.enum(["em_dia", "em_atraso"]).optional().describe("Situacao global do cliente no plano; combinavel com aba e numero_parcela."),
  mes_referencia: z.string().trim().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Mes de referencia invalido. Use YYYY-MM.").optional().describe("Competencia de vencimento em YYYY-MM."),
  aging: z.enum(["1_30", "31_60", "61_mais"]).optional().describe("Envelhecimento de atraso; apenas aba em_atraso."),
  numero_parcela: z.coerce.number().int().min(2, "Parcela minima P2.").max(12, "Parcela maxima P12.").optional().describe("Recorte por parcela do plano (P2 a P12)."),
  dia_vencimento: z.coerce.number().int().refine((v) => v === 15 || v === 20, "Dia de vencimento deve ser 15 ou 20.").optional().describe("Recorte pelo dia do vencimento (15 ou 20)."),
  pagina: z.coerce.number().int().min(1, "Pagina deve ser maior ou igual a 1.").default(1).describe("Pagina atual, minimo 1."),
  por_pagina: z.coerce.number().int().min(1, "Por pagina deve ser maior ou igual a 1.").max(100, "Por pagina no maximo 100.").default(50).describe("Itens por pagina, de 1 a 100."),
  limite: z.coerce.number().int().min(1, "Limite deve ser maior ou igual a 1.").max(100, "Limite no maximo 100.").optional().describe("Alias de por_pagina usado na paginação MCP/Lab (pagina/limite)."),
}).strict();

export const CARGOS_EQUIPE = ["COLABORADOR", "GERENTE", "ADMINISTRADOR", "ADMINISTRADOR_FINANCEIRO"] as const;
export const TIPOS_META = ["PDV"] as const;
export const TIPOS_META_VALOR = ["VALOR", "VOLUME"] as const;
export const PERIODOS_META = ["SEMANAL", "MENSAIS", "TRIMESTRAL", "ANUAL", "PERSONALIZADO"] as const;
export const ORIGENS_RESULTADO_META = ["PAGAMENTOS", "ESTAGIO_GANHO"] as const;
export const CADENCIAS_META = ["SEMANAL_MES", "MENSAL", "TRIMESTRAL", "ANUAL", "PERSONALIZADO"] as const;
export const RECORRENCIAS_META = ["PONTUAL"] as const;
export const PERIODOS_TEMPLATE_META = ["SEMANA", "MES", "TRIMESTRE", "ANO", "PERSONALIZADO"] as const;

const schemaDataMeta = z
  .string()
  .trim()
  .min(1, "Data obrigatoria.")
  .refine((valor) => !Number.isNaN(new Date(valor).getTime()), "Data invalida.");

const schemaEscopoMetaOpcional = z
  .string()
  .trim()
  .min(1, "Escopo invalido.")
  .optional()
  .describe("UUID do PDV ou funcionário do escopo; vazio usa o escopo atual.")
  .transform((valor) => {
    if (!valor) return undefined;
    return valor;
  });

const schemaSemanaDoMes = z.coerce.number().int().min(1).max(4).describe("Semana do mês, de 1 a 4.");

const schemaBaseNovaMeta = z.object({
  titulo: z.string().trim().min(2, "Informe um titulo para a meta.").max(80, "Titulo muito longo.").describe("Título exibido para a meta."),
  tipo: z.enum(TIPOS_META, { message: "Tipo de meta invalido." }).describe("Escopo da meta."),
  tipo_meta: z.enum(TIPOS_META_VALOR, { message: "Indicador de meta invalido." }).describe("Indicador medido: valor financeiro ou volume."),
  origem_resultado: z.enum(ORIGENS_RESULTADO_META, { message: "Origem de resultado invalida." }).default("PAGAMENTOS").describe("Origem dos resultados considerados."),
  cadencia: z.enum(CADENCIAS_META, { message: "Cadencia invalida." }).default("SEMANAL_MES").describe("Cadência de acompanhamento da meta."),
  recorrencia: z.enum(RECORRENCIAS_META, { message: "Recorrencia invalida." }).default("PONTUAL").describe("Recorrência da meta."),
  criar_periodos_automaticamente: z.boolean().default(false).describe("Cria os períodos da meta automaticamente."),
  dividir_mensal_em_semanas: z.boolean().default(false).describe("Divide metas mensais em semanas."),
  estagio_ganho_min_ordem: z.coerce.number().int().min(1).max(99).optional().describe("Ordem mínima do estágio considerado como ganho."),
  alvo: z.coerce.number().positive("O alvo deve ser maior que zero.").describe("Valor ou volume alvo da meta."),
  periodo: z.enum(PERIODOS_META, { message: "Periodo invalido." }).describe("Periodicidade da meta."),
  data_inicio: schemaDataMeta.describe("Data inicial em YYYY-MM-DD."),
  data_fim: schemaDataMeta.describe("Data final em YYYY-MM-DD."),
  semana_do_mes: schemaSemanaDoMes.optional(),
  id_pdv: schemaEscopoMetaOpcional,
  id_funcionario: schemaEscopoMetaOpcional,
}).strict();


export const schemaCriarMeta = schemaBaseNovaMeta
  .superRefine((dados, ctx) => {
    const inicio = new Date(dados.data_inicio);
    const fim = new Date(dados.data_fim);
    if (inicio.getTime() > fim.getTime()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["data_fim"],
        message: "A data final deve ser igual ou posterior a data inicial.",
      });
    }

    if (!dados.id_pdv) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["id_pdv"],
        message: "Selecione a equipe da meta.",
      });
    }

    if (dados.id_funcionario) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["id_funcionario"],
        message: "As metas simplificadas sao sempre por equipe, sem colaborador vinculado.",
      });
    }

    if (dados.tipo !== "PDV") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["tipo"],
        message: "A meta simplificada usa apenas o escopo por equipe.",
      });
    }

    const cadenciasPorPeriodo: Record<(typeof PERIODOS_META)[number], (typeof CADENCIAS_META)[number]> = {
      SEMANAL: "SEMANAL_MES",
      MENSAIS: "MENSAL",
      TRIMESTRAL: "TRIMESTRAL",
      ANUAL: "ANUAL",
      PERSONALIZADO: "PERSONALIZADO",
    };

    if (dados.cadencia !== cadenciasPorPeriodo[dados.periodo]) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["cadencia"],
        message: "A cadencia precisa acompanhar o periodo escolhido.",
      });
    }

    if (dados.recorrencia !== "PONTUAL") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["recorrencia"],
        message: "A meta simplificada nao usa recorrencia automatica.",
      });
    }

    if (dados.origem_resultado === "PAGAMENTOS" && dados.tipo_meta !== "VALOR") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["tipo_meta"],
        message: "Pagamentos so podem ser medidos por valor.",
      });
    }
  });

export const schemaAtualizarMeta = z
  .object({
    titulo: z.string().trim().min(2, "Informe um titulo para a meta.").max(80, "Titulo muito longo.").optional().describe("Título exibido para a meta."),
    tipo_meta: z.enum(TIPOS_META_VALOR, { message: "Indicador de meta invalido." }).optional().describe("Indicador medido: valor financeiro ou volume."),
    origem_resultado: z.enum(ORIGENS_RESULTADO_META, { message: "Origem de resultado invalida." }).optional().describe("Origem dos resultados considerados."),
    cadencia: z.enum(CADENCIAS_META, { message: "Cadencia invalida." }).optional().describe("Cadência de acompanhamento da meta."),
    recorrencia: z.enum(RECORRENCIAS_META, { message: "Recorrencia invalida." }).optional().describe("Recorrência da meta."),
    criar_periodos_automaticamente: z.boolean().optional().describe("Cria os períodos da meta automaticamente."),
    dividir_mensal_em_semanas: z.boolean().optional().describe("Divide metas mensais em semanas."),
    estagio_ganho_min_ordem: z.coerce.number().int().min(1).max(99).optional().describe("Ordem mínima do estágio considerado como ganho."),
    alvo: z.coerce.number().positive("O alvo deve ser maior que zero.").optional().describe("Valor ou volume alvo da meta."),
    periodo: z.enum(PERIODOS_META, { message: "Periodo invalido." }).optional().describe("Periodicidade da meta."),
    data_inicio: schemaDataMeta.optional().describe("Data inicial em YYYY-MM-DD."),
    data_fim: schemaDataMeta.optional().describe("Data final em YYYY-MM-DD."),
    semana_do_mes: schemaSemanaDoMes.optional(),
    id_pdv: schemaEscopoMetaOpcional,
  })
  .strict()
  .refine((dados) => Object.keys(dados).length > 0, {
    message: "Informe ao menos um campo para atualizar.",
  });

export const schemaListarMetas = z.object({
  id_pdv: z.string().min(1, "PDV invalido.").optional().describe("UUID do PDV; vazio usa o escopo atual."),
  ativo: z.enum(["true", "false"]).optional().describe("Filtra metas ativas ou inativas."),
}).strict();

export const schemaRankingMetas = z.object({
  periodo: z.string().trim().max(40).optional().describe("Período do ranking."),
  id_pdv: z.string().min(1, "PDV invalido.").optional().describe("UUID do PDV; vazio usa o escopo atual."),
}).strict();

export const schemaValidarTetoMeta = schemaCriarMeta.extend({
  id_meta_atual: z.string().min(1, "Meta invalida.").optional().describe("UUID da meta atual ao editar."),
});

export const schemaCriarTemplateMeta = z.never();

export const schemaAtualizarFuncionario = z.object({
  nome: z.string().trim().min(2, "Nome deve ter ao menos 2 caracteres.").max(200, "Nome muito longo.").describe("Nome completo do funcionário."),
  email: z.string().trim().email("E-mail invalido.").optional().or(z.literal("")).describe("E-mail de login do funcionário."),
  cargo: z.enum(CARGOS_EQUIPE, { message: "Cargo invalido." }).describe("Cargo do funcionário."),
  id_pdv: z.string().min(1, "PDV invalido.").describe("UUID do PDV do funcionário."),
}).strict();

export const schemaInativarFuncionario = z.object({
  id_funcionario_destino: z.string().min(1, "Destino obrigatorio.").describe("UUID do funcionário que receberá os leads."),
  observacao: z.string().trim().max(500, "Observacao muito longa.").optional().describe("Motivo ou observação da inativação."),
}).strict();

export const schemaListarFuncionarios = z.object({
  busca: z.string().trim().max(200, "Busca muito longa.").optional().describe("Busca por nome, e-mail ou cargo."),
  status: z.enum(["TODOS", "ATIVO", "INATIVO"]).default("TODOS").describe("Filtra por status."),
  cargo: z.enum(["TODOS", ...CARGOS_EQUIPE]).default("TODOS").describe("Filtra por cargo."),
  id_pdv: z.string().min(1, "PDV invalido.").optional().describe("Filtra por PDV."),
  ordenar_por: z.enum(["nome", "email", "cargo", "status", "pdv", "criado_em"]).default("nome").describe("Campo de ordenação."),
  direcao: z.enum(["asc", "desc"]).default("asc").describe("Direção da ordenação."),
  pagina: z.coerce.number().int().min(1).default(1).describe("Página solicitada."),
  por_pagina: z.coerce.number().int().min(1).max(100).default(20).describe("Itens por página, até 100."),
}).strict();

export const schemaAlterarSenhaFuncionario = z.object({
  senha: z.string().min(6, "Senha precisa ter ao menos 6 caracteres.").max(100, "Senha muito longa.").describe("Nova senha do funcionário."),
}).strict();

export const schemaAcaoLoteFuncionarios = z.object({
  ids: z.array(z.string().min(1, "Funcionario invalido.")).min(1, "Selecione ao menos um colaborador.").max(500, "Máximo de 500 funcionários por lote.").describe("UUIDs dos funcionários selecionados."),
  acao: z.enum(["ATIVAR", "INATIVAR", "ALTERAR_CARGO", "ALTERAR_PDV"]).describe("Ação aplicada a todos os selecionados."),
  cargo: z.enum(CARGOS_EQUIPE).optional().describe("Novo cargo quando a ação é ALTERAR_CARGO."),
  id_pdv: z.string().min(1, "PDV invalido.").optional().describe("Novo PDV quando a ação é ALTERAR_PDV."),
  id_funcionario_destino: z.string().min(1, "Destino obrigatorio.").optional().describe("Funcionário que recebe leads ao inativar."),
  observacao: z.string().trim().max(500, "Observacao muito longa.").optional().describe("Observação do lote."),
}).strict();

export type AcaoLoteFuncionarios = z.infer<typeof schemaAcaoLoteFuncionarios>;

export function normalizarBuscaFuncionarios(valor?: string) {
  return normalizarTextoParaBusca(valor ?? "");
}

export function mensagemErroValidacao(erro: z.ZodError) {
  return erro.issues[0]?.message ?? "Dados inválidos.";
}

export const esquemaWhatsappChatMessagesQuery = z.object({
  leadId: z.string().trim().min(1, "Lead obrigatorio."),
});

export const esquemaWhatsappChatSendMessage = z.object({
  leadId: z.string().trim().min(1, "Lead obrigatorio."),
  text: z.string().trim().min(1, "Mensagem obrigatoria.").max(4096, "Mensagem muito longa."),
  clientTempId: z.string().trim().min(1, "ID temporario obrigatorio."),
});

export const esquemaWhatsappChatMarkRead = z.object({
  leadId: z.string().trim().min(1, "Lead obrigatorio."),
});

const TAMANHO_MAX_BASE64_AUDIO = 27 * 1024 * 1024;
const TAMANHO_MAX_BASE64_DOCUMENTO = 134 * 1024 * 1024;

export const esquemaWhatsappChatSendMedia = z.object({
  leadId: z.string().trim().min(1, "Lead obrigatorio."),
  mediaBase64: z
    .string()
    .trim()
    .min(1, "Arquivo obrigatorio.")
    .refine(
      (val) => {
        return val.length <= TAMANHO_MAX_BASE64_DOCUMENTO;
      },
      { message: "Arquivo muito grande. Limite: 100MB." },
    ),
  mimeType: z.string().trim().min(1, "Tipo de arquivo obrigatorio."),
  fileName: z.string().trim().min(1, "Nome do arquivo obrigatorio.").max(255),
  caption: z.string().trim().max(1024).optional(),
  clientTempId: z.string().trim().min(1, "ID temporario obrigatorio."),
});

export const esquemaWhatsappChatSendAudio = z.object({
  leadId: z.string().trim().min(1, "Lead obrigatorio."),
  audioBase64: z
    .string()
    .trim()
    .min(1, "Audio obrigatorio.")
    .refine(
      (val) => {
        return val.length <= TAMANHO_MAX_BASE64_AUDIO;
      },
      { message: "Audio muito grande. Limite: 20MB." },
    ),
  mimeType: z.string().trim().min(1, "Tipo de audio obrigatorio."),
  duration: z.number().min(0).max(300).optional(),
  clientTempId: z.string().trim().min(1, "ID temporario obrigatorio."),
});

// ============================================
// Transferência de Lead entre Colaboradores
// ============================================

export const esquemaCriarTransferencia = z.object({
  id_funcionario_destino: z.string().min(1, "Destinatario invalido.").describe("UUID do colaborador que receberá o lead."),
}).strict();

export const esquemaResponderTransferencia = z.object({
  acao: z.enum(["ACEITAR", "RECUSAR"], { message: "Acao deve ser ACEITAR ou RECUSAR." }).describe("Resposta à transferência."),
}).strict();

// ============================================
// Login como (impersonação de funcionário)
// ============================================

export const esquemaLoginComo = z.object({
  id_funcionario: z.string().trim().min(1, "id_funcionario obrigatorio."),
});
