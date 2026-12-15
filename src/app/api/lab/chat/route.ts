import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod/v4";
import { exigirSessao, respostaSemPermissao } from "@/lib/permissoes";
import { REGISTRO_MCP } from "@/lib/mcp/registro-completo";
import type { ContextoOperacao } from "@/lib/dominio";
import { getAiConfig } from "@/modules/laboratorio/ai-agent/lib/ai-client";
import {
  converterToolsOpenAi,
  criarExecutorMcpLab,
  executarLoopReact,
  SYSTEM_PROMPT_LAB,
  type EventoReact,
  type MensagemChat,
} from "@/modules/laboratorio/lab-chat/lib/react-loop";
import { criarProviderOpenAi } from "@/modules/laboratorio/lab-chat/lib/provider-openai";
import {
  labChatHabilitado,
  labChatPerfilPermitido,
} from "@/modules/laboratorio/lab-chat/lib/guardrail";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  mensagens: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().min(1).max(8000),
      }),
    )
    .min(1)
    .max(40),
});

function enviar(controller: ReadableStreamDefaultController, evento: EventoReact | { tipo: "erro"; erro: string }) {
  controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(evento)}\n\n`));
}

export async function POST(request: NextRequest) {
  const auth = await exigirSessao(request);
  if (auth.erro || !auth.sessao) return auth.erro ?? respostaSemPermissao();
  if (!labChatHabilitado()) {
    return NextResponse.json({ erro: "Lab chat desabilitado neste ambiente." }, { status: 404 });
  }
  if (!labChatPerfilPermitido(auth.sessao.perfil)) return respostaSemPermissao();

  const validacao = BodySchema.safeParse(await request.json().catch(() => null));
  if (!validacao.success) {
    return NextResponse.json({ erro: "Payload inválido: informe { mensagens: [{role, content}] }." }, { status: 400 });
  }

  // Provider padrão via env (LAB_CHAT_*); config por empresa é fallback.
  const configEnv = {
    apiKey: process.env.LAB_CHAT_API_KEY || "",
    baseUrl: process.env.LAB_CHAT_BASE_URL || "",
    model: process.env.LAB_CHAT_MODEL || "",
  };
  const config =
    configEnv.apiKey && configEnv.baseUrl && configEnv.model
      ? configEnv
      : await getAiConfig(auth.sessao.id_empresa);
  if (!config.apiKey) {
    return NextResponse.json({ erro: "Provider de IA não configurado para esta empresa." }, { status: 400 });
  }

  const contexto: ContextoOperacao = {
    id_usuario: auth.sessao.id_usuario,
    id_titular: auth.sessao.id_empresa,
    tipo_titular: "CONTA_EMPRESA",
    id_empresa: auth.sessao.id_empresa,
    perfil: auth.sessao.perfil,
    id_pdv: auth.sessao.id_pdv,
    id_chave_api: null,
    id_agente: null,
    origem: "MCP",
    correlation_id: randomUUID(),
    permitir_outbound_whatsapp: false,
  };

  const stream = new ReadableStream({
    async start(controller) {
      try {
        const mensagens: MensagemChat[] = [
          { role: "system", content: SYSTEM_PROMPT_LAB },
          ...validacao.data.mensagens.map((m) => ({ role: m.role, content: m.content }) as MensagemChat),
        ];
        await executarLoopReact({
          provider: criarProviderOpenAi({ baseUrl: config.baseUrl, apiKey: config.apiKey }),
          model: config.model,
          mensagens,
          tools: converterToolsOpenAi(REGISTRO_MCP, auth.sessao.perfil),
          executarTool: criarExecutorMcpLab(REGISTRO_MCP, contexto),
          maxSteps: 10,
          signal: request.signal,
          onEvento: (evento) => enviar(controller, evento),
        });
      } catch (erro) {
        enviar(controller, { tipo: "erro", erro: erro instanceof Error ? erro.message : "Erro inesperado." });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
