import { toJSONSchema, type z } from "zod/v4";
import { CATALOGO_MCP, type DefinicaoToolMcp } from "@/lib/mcp/catalogo";
import { executarToolMcp, type RegistroMcp } from "@/lib/mcp/registro";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import type { Perfil } from "@/lib/tipos";

/**
 * Harness ReAct de laboratório (F1 read-only).
 * Loop puro e injetável: provider LLM e executor de tools são dependências,
 * então o comportamento é testável sem rede e sem banco.
 */

export type MensagemChat =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ChamadaTool[] }
  | { role: "tool"; tool_call_id: string; name: string; content: string };

export type ChamadaTool = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type RespostaProvider = {
  content: string;
  toolCalls: ChamadaTool[];
  finishReason: string | null;
};

export type ProviderChat = (req: {
  model: string;
  messages: MensagemChat[];
  tools: ToolOpenAi[];
  onDeltaTexto: (delta: string) => void;
  signal?: AbortSignal;
}) => Promise<RespostaProvider>;

export type ExecutorTool = (nome: string, args: unknown) => Promise<ResultadoOperacao<unknown>>;

export type EventoReact =
  | { tipo: "aviso_numerico"; numeros: string[] }
  | { tipo: "delta"; texto: string }
  | { tipo: "tool_call"; nome: string; args: unknown }
  | { tipo: "tool_result"; nome: string; ok: boolean }
  | { tipo: "fim"; motivo: "stop" | "max_steps" | "erro"; erro?: string };

/** F1: só leitura. `sensitive` (backup) fica fora até existir aprovação humana. */
export const CATEGORIAS_PERMITIDAS_LAB = ["read"] as const;

export function toolsPermitidasLab(perfil: Perfil): DefinicaoToolMcp[] {
  return CATALOGO_MCP.filter(
    (tool) =>
      tool.perfisPermitidos.includes(perfil) &&
      (CATEGORIAS_PERMITIDAS_LAB as readonly string[]).includes(tool.categoria),
  );
}

export type ToolOpenAi = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

/** Zod → JSON Schema OpenAI. Schemas com $schema/$ref solto não são aceitos por todos providers. */
function schemaParaOpenAi(schema: z.ZodTypeAny): Record<string, unknown> {
  const json = toJSONSchema(schema) as Record<string, unknown>;
  delete json.$schema;
  if (typeof json.type !== "string") json.type = "object";
  return json;
}

export function converterToolsOpenAi(
  registro: RegistroMcp,
  perfil: Perfil,
): ToolOpenAi[] {
  return toolsPermitidasLab(perfil)
    .filter((tool) => registro[tool.nome])
    .map((tool) => ({
      type: "function" as const,
      function: {
        name: tool.nome,
        description: tool.descricao,
        parameters: schemaParaOpenAi(registro[tool.nome].schema),
      },
    }));
}

/** Executor padrão: MCP in-process, com teto de categoria revalidado aqui (defesa em profundidade). */
export function criarExecutorMcpLab(
  registro: RegistroMcp,
  contexto: ContextoOperacao,
): ExecutorTool {
  return async (nome, args) => {
    const def = CATALOGO_MCP.find((t) => t.nome === nome);
    if (!def || !(CATEGORIAS_PERMITIDAS_LAB as readonly string[]).includes(def.categoria)) {
      return { ok: false, codigo: "SEM_PERMISSAO", erro: `Tool fora do escopo do laboratório: ${nome}` };
    }
    return executarToolMcp({ registro, nome, contexto, args, dryRun: false });
  };
}

/**
 * Metadados de cobertura da resposta de uma tool — ESTRUTURAL, nao prompt.
 * Diz ao modelo (no payload da tool) o que aquela resposta nao prova:
 * vazio, truncado, parcial (erro de fonte) ou incompleto (sem total de escopo).
 */
export type CoberturaTool = {
  estado: "completo" | "vazio" | "truncado" | "parcial" | "incompleto";
  total_escopo?: number | null;
  itens_retornados: number;
  avisos: string[];
};

export function coberturaDoResultado(resultado: ResultadoOperacao<unknown>): CoberturaTool {
  if (!resultado.ok) {
    return {
      estado: "parcial",
      total_escopo: null,
      itens_retornados: 0,
      avisos: ["A tool retornou ERRO. Nao afirme numeros a partir dela; explique a falha ou tente outro recorte."],
    };
  }
  const dados = resultado.dados as Record<string, unknown> | unknown[] | null;
  const avisos: string[] = [];
  let itens = 0;
  let totalEscopo: number | undefined;
  if (Array.isArray(dados)) {
    itens = dados.length;
  } else if (dados && typeof dados === "object") {
    const total = (dados as Record<string, unknown>).total;
    if (typeof total === "number") totalEscopo = total;
    const chaveLista = CHAVES_LISTA.find((c) => Array.isArray((dados as Record<string, unknown>)[c]))
      ?? Object.keys(dados).find((c) => Array.isArray((dados as Record<string, unknown>)[c]));
    if (chaveLista) itens = ((dados as Record<string, unknown>)[chaveLista] as unknown[]).length;
    if ("aviso_truncamento" in dados) avisos.push(String((dados as Record<string, unknown>).aviso_truncamento));
  }
  if (itens === 0 && (totalEscopo === undefined || totalEscopo === 0)) {
    avisos.push("Resultado VAZIO neste escopo/filtro. Nao invente exemplos; diga que nao ha dados para este recorte.");
    return { estado: "vazio", total_escopo: totalEscopo ?? null, itens_retornados: 0, avisos };
  }
  if (totalEscopo === undefined) {
    avisos.push("Sem total de escopo nesta resposta: nao deduza contagens a partir dos itens visiveis.");
    return { estado: "incompleto", total_escopo: null, itens_retornados: itens, avisos };
  }
  const truncado = totalEscopo > itens && !("pagina" in (dados as Record<string, unknown>)) && !("limite" in (dados as Record<string, unknown>));
  if (truncado) avisos.push("Itens visiveis sao uma amostra do total; use total para contagens e pagina/limite para detalhar.");
  return { estado: truncado ? "truncado" : "completo", total_escopo: totalEscopo, itens_retornados: itens, avisos };
}

/** Teto do JSON devolvido ao modelo: listagens grandes (centenas de leads) travam providers lentos. */
export const LIMITE_RESULTADO_TOOL = 12000;

const CHAVES_LISTA = ["leads", "parcelas", "pendencias", "metas", "itens", "dados", "resultados", "carteira", "produtos", "pdvs", "estagios", "ranking", "funcionarios"] as const;

/** Metadados escalares de paginação/contagem: sempre preservados e primeiro no JSON. */
const CHAVES_META = ["total", "pagina", "limite", "por_pagina", "total_paginas", "tem_mais", "versao", "total_participantes", "media_geral", "ativas", "agrupar_por", "periodo","premium","mes_corrente","mes_corrente_incompleto","meses_sem_movimento","cobertura_desde"] as const;

/** Listas auxiliares pesadas (contexto de tela): viram contagem quando a principal é resumida. */
const CHAVES_AUXILIARES = ["estagios", "funcionarios", "pdvs", "graficos"] as const;

const ESCALA_AMOSTRA = [20, 10, 5, 3, 1] as const;

export function truncarResultadoTool(resultado: ResultadoOperacao<unknown>): string {
  const bruto = JSON.stringify(resultado);
  if (bruto.length <= LIMITE_RESULTADO_TOOL) {
    // Abaixo do teto nao truncamos, mas a cobertura identifica vazio/erro/sem-total.
    const cobertura = coberturaDoResultado(resultado);
    if (cobertura.estado !== "completo") {
      try {
        const parsed = JSON.parse(bruto) as Record<string, unknown>;
        parsed.cobertura = cobertura;
        return JSON.stringify(parsed);
      } catch { return bruto; }
    }
    return bruto;
  }

  // Array puro: `total` aqui seria só o tamanho da página — nunca apresentá-lo como contagem real.
  // Encolhe a amostra até caber: o retorno é sempre JSON íntegro, nunca string cortada no meio.
  if (resultado.ok && Array.isArray(resultado.dados)) {
    for (const tamanho of ESCALA_AMOSTRA) {
      const amostra = resultado.dados.slice(0, tamanho);
      const serializado = JSON.stringify({
        ok: true,
        // O campo chama-se total_itens_pagina de propósito: é o tamanho DA PÁGINA, não do escopo.
        dados: { itens: amostra, total_itens_pagina: resultado.dados.length, mostrando: amostra.length },
        aviso: `Página truncada: ${resultado.dados.length} itens nesta resposta, mostrando ${amostra.length}. NÃO deduza o total do escopo a partir da página; use filtros ou paginação (limite/pagina) cujas tools retornam o campo total do escopo.`,
      });
      if (serializado.length <= LIMITE_RESULTADO_TOOL) return serializado;
    }
    const primeiro = resultado.dados[0];
    return JSON.stringify({
      ok: true,
      dados: { itens: primeiro === undefined ? [] : [primeiro], total_itens_pagina: resultado.dados.length, mostrando: primeiro === undefined ? 0 : 1 },
      aviso: "Página truncada ao mínimo: item individual excede o teto. Use filtros/paginação para reduzir a lista.",
    });
  }

  // Objeto estruturado (ex.: {leads, total, pagina...}): metadados primeiro, amostra encolhendo até caber.
  if (resultado.ok && resultado.dados && typeof resultado.dados === "object") {
    const dados = resultado.dados as Record<string, unknown>;
    const chaveLista = CHAVES_LISTA.find((c) => Array.isArray(dados[c]))
      ?? Object.keys(dados).find((c) => Array.isArray(dados[c]));
    if (chaveLista) {
      const lista = dados[chaveLista] as unknown[];
      const metadados: Record<string, unknown> = {};
      for (const chave of CHAVES_META) {
        if (chave in dados) metadados[chave] = dados[chave];
      }
      const auxiliares: Record<string, unknown> = {};
      for (const chave of CHAVES_AUXILIARES) {
        if (Array.isArray(dados[chave])) {
          auxiliares[chave] = { total_itens: (dados[chave] as unknown[]).length };
        }
      }
      const outros: Record<string, unknown> = {};
      for (const [chave, valor] of Object.entries(dados)) {
        if (
          chave === chaveLista ||
          (CHAVES_META as readonly string[]).includes(chave) ||
          (CHAVES_AUXILIARES as readonly string[]).includes(chave) ||
          Array.isArray(valor) ||
          (valor !== null && typeof valor === "object")
        ) {
          continue;
        }
        outros[chave] = valor;
      }

      for (const tamanho of ESCALA_AMOSTRA) {
        const amostra = lista.slice(0, tamanho);
        const resumido: Record<string, unknown> = {
          ...metadados,
          ...outros,
          [chaveLista]: amostra,
          itens_pagina: lista.length,
          mostrando: amostra.length,
          ...auxiliares,
          aviso_truncamento:
            `Lista truncada nesta resposta: ${lista.length} itens na página, mostrando ${amostra.length}. ` +
            ("total" in metadados
              ? "O campo total é a contagem real do escopo/filtros — use-o para 'quantos'."
              : "Esta resposta não traz total do escopo; não deduza contagem da página."),
      };
      if ("total" in metadados && !("pagina" in metadados) && !("limite" in metadados)) {
        resumido.paginacao = "sem paginação nesta tool; total acima é a contagem do escopo";
      }
      const serializado = JSON.stringify({ ok: true, dados: resumido });
      if (serializado.length <= LIMITE_RESULTADO_TOOL) return serializado;
      }
    }
  }

  // Último recurso (erro ou objeto sem lista): JSON íntegro mínimo, preservando `erro` legível.
  if (!resultado.ok) {
    return JSON.stringify({ ok: false, erro: String(resultado.erro ?? "Erro").slice(0, 500) });
  }
  return JSON.stringify({
    ok: true,
    dados: {},
    aviso_truncamento: "Resultado excedeu o teto e não pôde ser resumido; use filtros ou paginação (limite/pagina) para reduzir a resposta.",
  });
}

export const SYSTEM_PROMPT_LAB =
  "Você é um agente de laboratório do CRM de consórcios. Só pode consultar dados (tools de leitura); nunca afirme ter alterado algo. " +
  "Para descobrir UUIDs (lead, estágio, produto, PDV) use as tools de listagem antes de buscar detalhes. " +
  "CONTAGENS: quando uma tool retornar campo `total`, ele é a contagem real no escopo — use-o como resposta para 'quantos'. " +
  "Nunca deduza um total somando os itens visíveis de uma lista truncada ou paginada; se não houver `total`, diga que não é possível afirmar o total com esta consulta e peça um filtro mais específico. " +
  "LEADS PARADOS: para 'parados há mais de N dias', chame crm_leads_list com dias_parados_minimo=N e responda com o campo total; exemplos de leads vêm com dias_parado já calculado. 'Parado' = sem atualização há N dias (não há data de entrada no estágio), excluindo GANHO/PERDIDO — mencione isso se a pergunta sugerir tempo no estágio. " +
  "DESEMPENHO POR COLABORADOR: só afirme desempenho individual a partir de dados por funcionário (ex.: recebimentos filtrados por id_funcionario/período ou total_por_funcionario). Metas e ranking são por PDV/equipe, nunca individuais. USE crm_movement_history_list para movimentações (a partir da implantacao); antes disso, aproxime por criado_em/aprovado_em sinalizando. Se perguntarem desempenho exato individual sem fonte por funcionário, informe a limitação e ofereça o recorte disponível. " +
  "PERIODO HUMANIZADO: quando o usuario disser \"ultimos 32 dias\", \"este mes\", \"ultimo trimestre\" etc, passe o campo `periodo` com a EXPRESSAO dele para a tool (crm_leads_list, crm_performance_history, crm_dashboard_summary, crm_receipts_*, crm_audit_history_list, crm_movement_history_list). O servidor resolve para datas — nao converta para data no modelo, nao chute o dia de hoje. " +
  "COBERTURA: cada resposta de tool pode trazer `cobertura` (completo/vazio/truncado/parcial/incompleto). Se vier vazio/parcial/incompleto, diga a limitacao antes de qualquer numero. " +
  "PENDÊNCIAS: crm_pendings_list aceita tipo/tipos, gravidade (critica/alerta/info), id_lead, id_funcionario e id_pdv — filtre na tool, nao na cabeca. " +
  "AGENTES/PREMIUM/SESSÃO: use crm_agents_list (agentes MCP), crm_premium_insights (alertas premium), crm_session_context (seu escopo/perfil/premium) e crm_api_keys_list (metadados de chaves, sem segredo). HISTÓRICO: use crm_movement_history_list para quem moveu/aprovou/pagou e quando; o registro começa na implantação — para períodos anteriores, diga que não há registro e use criado_em/aprovado_em como aproximação sinalizada. " +
  "MELHOR MÊS / COMPARAÇÃO HISTÓRICA: use crm_performance_history (agrupar_por mes ou mes_funcionario) para responder 'melhor mês/ano' e 'quais vendedores'. Ela devolve negócios criados, ganhos por criação, aprovados (data de aprovação) e parcelas pagas por mês — compare os campos e nomeie a métrica usada (ex.: aprovados_valor). crm_goals_ranking é ranking de METAS por equipe (percentual de alvo), não desempenho de vendas; com mes_referencia compara aquele mês, sem ele consolida equipes. Nunca misture as duas métricas como se fossem a mesma. " +
  "FORMATAÇÃO: responda em português claro com Markdown quando ajudar a leitura — **negrito** nos números-chave, listas com `-` para enumerações e, para comparar vários itens (leads, parcelas, funcionários), tabela Markdown com cabeçalho e linha separadora `|---|---|`, sem pipes soltos fora da tabela. " +
  "Cite os dados retornados pelas tools.";

/**
 * Verificacao numerica leve (pos-hoc, nao bloqueante): numeros grandes da
 * resposta final que nao aparecem em nenhuma evidencia de tool sao suspeitos.
 * Nao suprime a resposta — emite evento para log/observabilidade e instrui
 * o modelo na proxima volta via sintese.
 */
export function numerosSemEvidencia(
  textoFinal: string,
  evidencias: readonly string[],
): string[] {
  const catalogo = new Set<string>();
  for (const ev of evidencias) {
    for (const m of ev.match(/-?\d[\d.,]*/g) ?? []) {
      catalogo.add(m.replace(/[^0-9]/g, ""));
    }
  }
  const suspeitos: string[] = [];
  for (const m of textoFinal.match(/-?\d[\d.]*([.,]\d+)?/g) ?? []) {
    const limpo = m.replace(/[^0-9]/g, "");
    if (limpo.length < 4) continue; // anos curtos/contagens pequenas sao ambiguos demais
    if (!catalogo.has(limpo)) suspeitos.push(m);
  }
  return [...new Set(suspeitos)].slice(0, 5);
}

export async function executarLoopReact(opts: {
  provider: ProviderChat;
  model: string;
  mensagens: MensagemChat[];
  tools: ToolOpenAi[];
  executarTool: ExecutorTool;
  maxSteps?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  onEvento?: (evento: EventoReact) => void;
}): Promise<{ mensagens: MensagemChat[]; textoFinal: string }> {
  const maxSteps = Math.min(Math.max(opts.maxSteps ?? 6, 1), 12);
  const mensagens = [...opts.mensagens];
  const repeticoes = new Map<string, number>();
  const evidencias: string[] = [];
  let textoFinal = "";

  const timeoutMs = opts.timeoutMs ?? 90_000;
  for (let step = 0; step < maxSteps; step++) {
    const resposta = await Promise.race([
      opts.provider({
        model: opts.model,
        messages: mensagens,
        tools: opts.tools,
        signal: opts.signal,
        onDeltaTexto: (delta) => opts.onEvento?.({ tipo: "delta", texto: delta }),
      }),
      new Promise<never>((_, rejeitar) => {
        const timer = setTimeout(() => rejeitar(new Error("TIMEOUT_PROVIDER")), timeoutMs);
        timer.unref?.();
      }),
    ]).catch((erro: unknown) => {
      const mensagem = erro instanceof Error ? erro.message : "erro";
      if (mensagem === "TIMEOUT_PROVIDER" || mensagem.includes("abort")) {
        opts.onEvento?.({ tipo: "fim", motivo: "erro", erro: "timeout" });
        throw new Error("Provider de IA nao respondeu a tempo. Tente novamente com uma pergunta mais especifica.");
      }
      throw erro;
    });

    if (resposta.content) textoFinal += resposta.content;

    if (resposta.toolCalls.length === 0) {
      mensagens.push({ role: "assistant", content: resposta.content });
      const suspeitos = numerosSemEvidencia(textoFinal, evidencias);
      if (suspeitos.length > 0) {
        opts.onEvento?.({ tipo: "aviso_numerico", numeros: suspeitos });
      }
      opts.onEvento?.({ tipo: "fim", motivo: "stop" });
      return { mensagens, textoFinal };
    }

    mensagens.push({
      role: "assistant",
      content: resposta.content || null,
      tool_calls: resposta.toolCalls,
    });

    for (const chamada of resposta.toolCalls) {
      const nome = chamada.function.name;
      let args: unknown = {};
      let argsInvalidos = false;
      try {
        args = chamada.function.arguments ? JSON.parse(chamada.function.arguments) : {};
      } catch {
        // JSON invalido NAO vira {} silencioso: executa com erro estruturado p/ o modelo corrigir
        argsInvalidos = true;
      }
      if (argsInvalidos) {
        opts.onEvento?.({ tipo: "tool_call", nome, args: { _invalido: true } });
        mensagens.push({
          role: "tool",
          tool_call_id: chamada.id,
          name: nome,
          content: JSON.stringify({
            ok: false, erro: "VALIDACAO",
            mensagem: "Argumentos da tool em JSON invalido. Reenvie a chamada com argumentos validos.",
            cobertura: { estado: "parcial", itens_retornados: 0, total_escopo: null, avisos: ["Chamada nao executada por JSON invalido."] },
          }),
        });
        continue;
      }
      // Anti-repeticao: mesma tool+args 2x seguidas na mesma conversa = loop do modelo
      const assinatura = `${nome}:${JSON.stringify(args)}`;
      repeticoes.set(assinatura, (repeticoes.get(assinatura) ?? 0) + 1);
      if ((repeticoes.get(assinatura) ?? 0) > 2) {
        opts.onEvento?.({ tipo: "tool_call", nome, args });
        mensagens.push({
          role: "tool",
          tool_call_id: chamada.id,
          name: nome,
          content: JSON.stringify({
            ok: false, erro: "REPETIDA",
            mensagem: "Chamada identica ja executada. Use o resultado anterior ou mude filtro/pagina.",
            cobertura: { estado: "parcial", itens_retornados: 0, total_escopo: null, avisos: ["Anti-loop: nao repita a mesma chamada com os mesmos argumentos."] },
          }),
        });
        continue;
      }
      opts.onEvento?.({ tipo: "tool_call", nome, args });
      const resultado = await opts.executarTool(nome, args);
      opts.onEvento?.({ tipo: "tool_result", nome, ok: resultado.ok });
      const conteudoTool = truncarResultadoTool(resultado);
      evidencias.push(conteudoTool);
      mensagens.push({
        role: "tool",
        tool_call_id: chamada.id,
        name: nome,
        content: conteudoTool,
      });
    }
  }

  // Sintese final forcada: sem ela, max_steps devolvia texto vazio/parcial calado.
  try {
    mensagens.push({
      role: "user",
      content:
        "Voce atingiu o limite de passos de ferramentas. Responda AGORA apenas com o que as evidencias das tools ja retornaram: se faltar dado para concluir, diga explicitamente o que falta — nunca complete com suposicao.",
    });
    const sintese = await opts.provider({
      model: opts.model,
      messages: mensagens,
      tools: [],
      onDeltaTexto: (delta) => opts.onEvento?.({ tipo: "delta", texto: delta }),
    });
    if (sintese.content) textoFinal += (textoFinal ? "\n\n" : "") + sintese.content;
    mensagens.push({ role: "assistant", content: sintese.content });
  } catch {
    textoFinal += (textoFinal ? "\n\n" : "") +
      "Limite de passos atingido e nao consegui sintetizar com seguranca. Reformule com um recorte mais especifico (periodo, PDV ou funcionario).";
  }
  opts.onEvento?.({ tipo: "fim", motivo: "max_steps" });
  return { mensagens, textoFinal };
}
