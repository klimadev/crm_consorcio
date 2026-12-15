import type { ChamadaTool, MensagemChat, ProviderChat, RespostaProvider, ToolOpenAi } from "./react-loop";

/**
 * Provider OpenAI-compatível via fetch cru (mesmo padrão de ai-agent/lib/ai-client.ts).
 * Aceita `stream:true` (SSE) e cai para JSON simples se o endpoint ignorar o stream.
 */
export function criarProviderOpenAi(opts: {
  baseUrl: string;
  apiKey: string;
}): ProviderChat {
  const base = opts.baseUrl.replace(/\/$/, "");
  return async ({ model, messages, tools, onDeltaTexto, signal }) => {
    const response = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${opts.apiKey}`,
      },
      body: JSON.stringify({ model, messages, tools, tool_choice: "auto", stream: true }),
      signal,
    });
    if (!response.ok) {
      throw new Error(`Provider LLM retornou ${response.status}: ${(await response.text()).slice(0, 300)}`);
    }
    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("text/event-stream") && response.body) {
      return lerStreamSse(response.body, onDeltaTexto);
    }
    return lerJson((await response.json()) as Record<string, unknown>);
  };
}

type DeltaChunk = {
  choices?: Array<{
    delta?: {
      content?: string | null;
      tool_calls?: Array<{
        index?: number;
        id?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
    finish_reason?: string | null;
  }>;
};

function acumular(delta: DeltaChunk["choices"][number]["delta"] & {}, estado: {
  content: string;
  toolCalls: Map<number, ChamadaTool>;
}): void {
  if (delta?.content) {
    estado.content += delta.content;
  }
  for (const tc of delta?.tool_calls ?? []) {
    const idx = tc.index ?? estado.toolCalls.size;
    const atual = estado.toolCalls.get(idx) ?? {
      id: tc.id ?? `call_${idx}`,
      type: "function" as const,
      function: { name: "", arguments: "" },
    };
    if (tc.id) atual.id = tc.id;
    if (tc.function?.name) atual.function.name += tc.function.name;
    if (tc.function?.arguments) atual.function.arguments += tc.function.arguments;
    estado.toolCalls.set(idx, atual);
  }
}

async function lerStreamSse(
  body: ReadableStream<Uint8Array>,
  onDeltaTexto: (delta: string) => void,
): Promise<RespostaProvider> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const estado = { content: "", toolCalls: new Map<number, ChamadaTool>() };
  let finishReason: string | null = null;
  let buffer = "";

  const processarLinha = (linha: string) => {
    const trimmed = linha.trim();
    if (!trimmed.startsWith("data:")) return;
    const payload = trimmed.slice(5).trim();
    if (payload === "[DONE]") return;
    try {
      const parsed = JSON.parse(payload) as DeltaChunk;
      const choice = parsed.choices?.[0];
      if (!choice) return;
      if (choice.delta?.content) onDeltaTexto(choice.delta.content);
      acumular(choice.delta ?? {}, estado);
      if (choice.finish_reason) finishReason = choice.finish_reason;
    } catch {
      // linha SSE parcial/inválida: ignora, igual ao ai-client existente
    }
  };

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const linhas = buffer.split("\n");
    buffer = linhas.pop() ?? "";
    for (const linha of linhas) processarLinha(linha);
  }
  if (buffer) processarLinha(buffer);

  return {
    content: estado.content,
    toolCalls: [...estado.toolCalls.values()].filter((c) => c.function.name),
    finishReason,
  };
}

function lerJson(json: Record<string, unknown>): RespostaProvider {
  const choice = (json.choices as Array<Record<string, unknown>> | undefined)?.[0];
  const message = (choice?.message ?? {}) as {
    content?: string | null;
    tool_calls?: ChamadaTool[];
  };
  return {
    content: message.content ?? "",
    toolCalls: message.tool_calls ?? [],
    finishReason: (choice?.finish_reason as string | undefined) ?? null,
  };
}

export type { MensagemChat, ToolOpenAi };
