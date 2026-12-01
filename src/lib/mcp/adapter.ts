import { randomUUID } from "node:crypto";
import {
  isInitializeRequest,
  McpServer,
  WebStandardStreamableHTTPServerTransport,
  type CallToolResult,
} from "@modelcontextprotocol/server";
import type {
  CategoriaEfeito,
  ContextoOperacao,
} from "@/lib/dominio";
import type { DadosAprovacaoMcp } from "@/lib/mcp/aprovacao";
import type { DadosAuditoriaMcp } from "@/lib/mcp/auditoria";
import { CATALOGO_MCP } from "@/lib/mcp/catalogo";
import type { AutonomiaMcp } from "@/lib/mcp/configuracao";
import { avaliarExecucaoTool, obterConfiguracaoMcp } from "@/lib/mcp/configuracao";
import type { ResultadoRateLimit } from "@/lib/mcp/rate-limit";
import type { RegistroMcp } from "@/lib/mcp/registro";
import { argumentosDeNegocio, executarToolMcp } from "@/lib/mcp/registro";
import { validarRequisicaoMcp } from "@/lib/mcp/seguranca-http";

export type AgenteMcp = {
  id: string;
  versaoId: string;
  nome: string;
  descricao?: string | null;
  instrucoes: string;
  modeloRecomendado?: string | null;
  tools: readonly string[];
  autonomia: Readonly<Record<CategoriaEfeito, AutonomiaMcp>>;
};

export type ResultadoResolverChaveMcp =
  | { ok: true; contexto: ContextoOperacao }
  | {
      ok: false;
      status: 401 | 403 | 503;
      codigo: string;
      erro: string;
    };

export interface ResolverChaveMcp {
  (bearer: string, correlationId: string): Promise<ResultadoResolverChaveMcp>;
}

export interface ResolverAgenteMcp {
  (contexto: ContextoOperacao, headerAgente: string | null): Promise<AgenteMcp | null>;
}

export interface ListarAgentesMcp {
  (contexto: ContextoOperacao): Promise<readonly AgenteMcp[]>;
}

export interface PortaRateLimitMcp {
  consumir(entrada: {
    idChaveApi: string;
    categoria: CategoriaEfeito;
  }): Promise<ResultadoRateLimit>;
}

export interface PortaAuditoriaMcp<Transacao = unknown> {
  registrar(contexto: ContextoOperacao, dados: DadosAuditoriaMcp): Promise<unknown>;
  executarMutacao<T>(
    contexto: ContextoOperacao,
    dados: DadosAuditoriaMcp,
    mutacao: (tx: Transacao) => Promise<T>,
  ): Promise<T>;
}

export type SolicitacaoAprovacaoMcp = {
  id: string;
  tipo_recurso: string | null;
  id_recurso: string | null;
  resumo_redigido: string;
  expira_em: Date;
};

export interface PortaAprovacaoMcp<Transacao = unknown> {
  solicitar(
    contexto: ContextoOperacao,
    entrada: DadosAprovacaoMcp,
  ): Promise<SolicitacaoAprovacaoMcp>;
  consumir(
    tx: Transacao,
    contexto: ContextoOperacao,
    entrada: DadosAprovacaoMcp & { aprovacaoId: string },
  ): Promise<unknown>;
}

export interface PortaIdempotenciaMcp<Transacao = unknown> {
  executar<T>(
    tx: Transacao,
    contexto: ContextoOperacao,
    entrada: { chave: string; operacao: unknown },
    mutacao: () => Promise<T>,
  ): Promise<{ resultado: T; idempotente: boolean }>;
}

export type RecursoTemporarioMcp = {
  conteudo: Buffer;
  mime_type: string;
};

export interface LerRecursoTemporarioMcp {
  (contexto: ContextoOperacao, uri: string): Promise<RecursoTemporarioMcp | null>;
}

export type DependenciasMcp<Transacao = unknown> = {
  ambiente?: NodeJS.ProcessEnv;
  registro: RegistroMcp;
  resolverChave: ResolverChaveMcp;
  resolverAgente: ResolverAgenteMcp;
  listarAgentes: ListarAgentesMcp;
  rateLimit: PortaRateLimitMcp;
  auditoria: PortaAuditoriaMcp<Transacao>;
  aprovacao: PortaAprovacaoMcp<Transacao>;
  idempotencia: PortaIdempotenciaMcp<Transacao>;
  lerRecursoTemporario: LerRecursoTemporarioMcp;
};

export type AdapterMcp = (requisicao: Request) => Promise<Response>;

const TTL_SESSAO_PADRAO_MS = 30 * 60 * 1000;
const MAX_SESSOES_PADRAO = 128;

type SessaoMcp = {
  transport: WebStandardStreamableHTTPServerTransport;
  server: McpServer;
  contexto: ContextoOperacao;
  fingerprint: string;
  ultimaAtividade: number;
  obterRetryAfter: () => number | null;
  limparRetryAfter: () => void;
};

function fingerprintSessao(
  contexto: ContextoOperacao,
  versaoAgente: string | null,
): string {
  return [
    contexto.id_empresa,
    contexto.id_chave_api ?? "",
    contexto.id_usuario,
    contexto.id_titular,
    contexto.tipo_titular,
    contexto.perfil,
    contexto.id_pdv ?? "",
    contexto.id_agente ?? "",
    versaoAgente ?? "",
    contexto.dry_run ? "dry-run" : "real",
  ].join(":");
}

function respostaComRetryAfter(
  response: Response,
  retryAfterSegundos: number | null,
  correlationId: string,
): Response {
  if (retryAfterSegundos === null) return response;
  const headers = new Headers(response.headers);
  headers.set("Retry-After", String(retryAfterSegundos));
  headers.set("x-correlation-id", correlationId);
  return new Response(response.body, {
    status: 429,
    statusText: "Too Many Requests",
    headers,
  });
}

function respostaHttp(
  status: number,
  erro: string,
  correlationId: string,
  headers?: Record<string, string>,
) {
  return Response.json(
    { erro, correlationId },
    { status, headers: { "x-correlation-id": correlationId, ...headers } },
  );
}

type ResultadoToolMcp =
  | { ok: true; dados: unknown }
  | {
      ok: false;
      codigo: string;
      erro: string;
      detalhes?: Record<string, unknown>;
    };

function respostaTool(
  resultado: ResultadoToolMcp,
  correlationId: string,
): CallToolResult {
  if (resultado.ok) {
    return { content: [{ type: "text" as const, text: JSON.stringify(resultado.dados) }] };
  }
  return {
    isError: true as const,
    content: [{
      type: "text" as const,
      text: JSON.stringify({
        codigo: resultado.codigo,
        erro: resultado.erro,
        detalhes: resultado.detalhes,
        correlationId,
      }),
    }],
  };
}

function falhaTool(
  codigo: string,
  erro: string,
  detalhes?: Record<string, unknown>,
): ResultadoToolMcp {
  return { ok: false, codigo, erro, ...(detalhes ? { detalhes } : {}) };
}

function erroComoResultado(erro: unknown): ResultadoToolMcp {
  if (erro && typeof erro === "object" && "codigo" in erro && "message" in erro) {
    const { codigo, message } = erro as { codigo?: unknown; message?: unknown };
    if (typeof codigo === "string" && typeof message === "string") {
      return falhaTool(codigo, message);
    }
  }
  return falhaTool("ERRO_INTERNO", "Erro interno.");
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function resolverChaveIdempotencia(args: unknown, requisicao: Request): string {
  if (args && typeof args === "object" && !Array.isArray(args)) {
    const chave = (args as Record<string, unknown>).chave_idempotencia;
    if (typeof chave === "string" && UUID_REGEX.test(chave)) return chave;
  }
  const header = requisicao.headers.get("idempotency-key");
  if (header && UUID_REGEX.test(header)) return header;
  return randomUUID();
}

function dadosMutacao(
  agente: AgenteMcp,
  tool: (typeof CATALOGO_MCP)[number],
  args: unknown,
  chaveIdempotencia: string,
): DadosAprovacaoMcp {
  const entradas = args && typeof args === "object" && !Array.isArray(args)
    ? Object.fromEntries(Object.entries(args))
    : {};
  const argumentos = Object.fromEntries(
    Object.entries(entradas).filter(
      ([nome]) => nome !== "aprovacao_id" && nome !== "chave_idempotencia",
    ),
  );
  const idRecurso = argumentos.id;
  return {
    idAgenteVersao: agente.versaoId,
    tool: tool.nome,
    versaoTool: tool.versao,
    tipoRecurso: tool.dominio,
    idRecurso: typeof idRecurso === "string" ? idRecurso : null,
    chaveIdempotencia,
    argumentos,
    resumoRedigido: `${tool.descricao} Solicitação MCP.`,
  };
}


function anotacoesTool(tool: (typeof CATALOGO_MCP)[number]) {
  return {
    readOnlyHint: tool.categoria === "read",
    destructiveHint: tool.categoria === "destructive",
    idempotentHint: tool.categoria === "read",
    openWorldHint: false,
  };
}

export function criarAdapterMcp<Transacao = unknown>(
  dependencias: DependenciasMcp<Transacao>,
): AdapterMcp {
  const sessoes = new Map<string, SessaoMcp>();

  function encerrarSessao(sessionId: string) {
    const sessao = sessoes.get(sessionId);
    if (!sessao) return;
    sessoes.delete(sessionId);
    void sessao.server.close();
  }

  return async (requisicao) => {
    const correlationId = requisicao.headers.get("x-correlation-id") ?? randomUUID();
    const ambiente = dependencias.ambiente ?? process.env;
    const validacao = validarRequisicaoMcp({
      method: requisicao.method,
      url: requisicao.url,
      headers: Object.fromEntries(requisicao.headers),
      ambiente,
    });
    if (!validacao.ok) {
      return respostaHttp(
        validacao.status,
        validacao.erro,
        correlationId,
        validacao.headers,
      );
    }

    const configuracao = obterConfiguracaoMcp(ambiente);
    if (!configuracao.enabled) {
      return respostaHttp(404, "MCP desabilitado.", correlationId);
    }

    const chave = await dependencias.resolverChave(validacao.bearer, correlationId);
    if (!chave.ok) {
      return respostaHttp(
        chave.status,
        chave.erro,
        correlationId,
        chave.status === 401 ? { "WWW-Authenticate": "Bearer" } : undefined,
      );
    }

    const agente = await dependencias.resolverAgente(
      chave.contexto,
      requisicao.headers.get("x-mcp-agent-id"),
    );
    const contexto: ContextoOperacao = {
      ...chave.contexto,
      id_agente: agente?.id ?? null,
      correlation_id: correlationId,
      origem: "MCP",
      permitir_outbound_whatsapp: false,
    };
    const sessionId = requisicao.headers.get("mcp-session-id");
    const corpo = requisicao.method === "POST"
      ? await requisicao.clone().json().catch(() => null)
      : null;
    const inicializando = isInitializeRequest(corpo);
    const fingerprint = fingerprintSessao(contexto, agente?.versaoId ?? null);
    const agora = Date.now();
    const ttlConfigurado = Number(ambiente.MCP_SESSION_TTL_MS);
    const ttlSessaoMs = Number.isFinite(ttlConfigurado)
      ? Math.max(60_000, ttlConfigurado)
      : TTL_SESSAO_PADRAO_MS;
    const maxConfigurado = Number(ambiente.MCP_MAX_SESSIONS);
    const maxSessoes = Number.isFinite(maxConfigurado)
      ? Math.max(1, maxConfigurado)
      : MAX_SESSOES_PADRAO;

    if (sessionId) {
      const sessao = sessoes.get(sessionId);
      if (!sessao || agora - sessao.ultimaAtividade > ttlSessaoMs) {
        encerrarSessao(sessionId);
        return respostaHttp(
          404,
          "Sessão MCP expirada ou inexistente.",
          correlationId,
        );
      }
      if (sessao.fingerprint !== fingerprint) {
        return respostaHttp(
          403,
          "Credenciais incompatíveis com a sessão MCP.",
          correlationId,
        );
      }
      Object.assign(sessao.contexto, contexto);
      sessao.ultimaAtividade = agora;
      sessao.limparRetryAfter();
      const response = await sessao.transport.handleRequest(requisicao);
      return respostaComRetryAfter(
        response,
        sessao.obterRetryAfter(),
        correlationId,
      );
    }

    if (inicializando) {
      for (const [id, sessao] of sessoes) {
        if (agora - sessao.ultimaAtividade > ttlSessaoMs) {
          encerrarSessao(id);
        }
      }
      while (sessoes.size >= maxSessoes) {
        const maisAntiga = [...sessoes.entries()].sort(
          ([, a], [, b]) => a.ultimaAtividade - b.ultimaAtividade,
        )[0];
        if (!maisAntiga) break;
        encerrarSessao(maisAntiga[0]);
      }
    }
    let retryAfterSegundos: number | null = null;
    const server = new McpServer(
      { name: "crm-consorcio", version: "1.0.0" },
      { capabilities: { tools: {}, prompts: {}, resources: {} } },
    );
    const agentesPermitidos = await dependencias.listarAgentes(contexto);
    for (const perfilAgente of agentesPermitidos) {
      const nome = `agente:${perfilAgente.id}`;
      const uri = `crm://agentes/${perfilAgente.id}`;
      const configuracaoAgente = {
        id: perfilAgente.id,
        versaoId: perfilAgente.versaoId,
        nome: perfilAgente.nome,
        descricao: perfilAgente.descricao ?? null,
        instrucoes: perfilAgente.instrucoes,
        modeloRecomendado: perfilAgente.modeloRecomendado ?? null,
        tools: perfilAgente.tools,
        autonomia: perfilAgente.autonomia,
      };
      server.registerPrompt(
        nome,
        { description: perfilAgente.descricao ?? `Perfil ${perfilAgente.nome}` },
        () => ({
          description: perfilAgente.descricao ?? `Perfil ${perfilAgente.nome}`,
          messages: [{
            role: "user",
            content: {
              type: "text",
              text: [
                perfilAgente.instrucoes,
                `Tools permitidas: ${perfilAgente.tools.join(", ")}`,
                `Autonomia: ${JSON.stringify(perfilAgente.autonomia)}`,
                `Versão: ${perfilAgente.versaoId}`,
              ].join("\n"),
            },
          }],
        }),
      );
      server.registerResource(
        nome,
        uri,
        {
          description: perfilAgente.descricao ?? `Perfil ${perfilAgente.nome}`,
          mimeType: "application/json",
        },
        async (uriRecurso) => ({
          contents: [{
            uri: uriRecurso.href,
            mimeType: "application/json",
            text: JSON.stringify(configuracaoAgente),
          }],
        }),
      );
    }
    server.server.removeRequestHandler("resources/read");
    server.server.setRequestHandler("resources/read", async (request) => {
      const uri = request.params.uri;
      const perfilAgente = agentesPermitidos.find(
        (item) => `crm://agentes/${item.id}` === uri,
      );
      if (perfilAgente) {
        return {
          contents: [{
            uri,
            mimeType: "application/json",
            text: JSON.stringify({
              id: perfilAgente.id,
              versaoId: perfilAgente.versaoId,
              nome: perfilAgente.nome,
              descricao: perfilAgente.descricao ?? null,
              instrucoes: perfilAgente.instrucoes,
              modeloRecomendado: perfilAgente.modeloRecomendado ?? null,
              tools: perfilAgente.tools,
              autonomia: perfilAgente.autonomia,
            }),
          }],
        };
      }
      if (uri.startsWith("crm://backup/")) {
        const recurso = await dependencias.lerRecursoTemporario(contexto, uri);
        if (recurso) {
          return {
            contents: [{
              uri,
              mimeType: recurso.mime_type,
              blob: recurso.conteudo.toString("base64"),
            }],
          };
        }
      }
      throw new Error("Recurso MCP não encontrado.");
    });

    const chamadas = new Map<string, (args: unknown) => Promise<CallToolResult>>();
    if (agente) {
      const toolsDoAgente = new Set(agente.tools);
      for (const tool of CATALOGO_MCP) {
        const definicao = dependencias.registro[tool.nome];
        if (
          !definicao ||
          !configuracao.toolsEnabled.has(tool.nome) ||
          !toolsDoAgente.has(tool.nome) ||
          !tool.perfisPermitidos.includes(contexto.perfil) ||
          (configuracao.mode === "read" && tool.categoria !== "read")
        ) continue;

        const executarChamada = async (args: unknown): Promise<CallToolResult> => {
          const iniciadoEm = new Date();
          const validacao = definicao.schema.safeParse(argumentosDeNegocio(args));
          const aprovacaoId = args && typeof args === "object" && "aprovacao_id" in args &&
            typeof args.aprovacao_id === "string" ? args.aprovacao_id : undefined;
          const chaveIdempotencia = resolverChaveIdempotencia(args, requisicao);
          const mutacao = validacao.success && tool.categoria !== "read"
            ? dadosMutacao(agente, tool, args, chaveIdempotencia)
            : null;
          const decisao = validacao.success && (tool.categoria === "read" || mutacao)
            ? avaliarExecucaoTool({
                configuracao,
                tool,
                perfil: contexto.perfil,
                toolsDoAgente,
              })
            : null;
          const auditoria: DadosAuditoriaMcp = {
            tool: tool.nome,
            versaoTool: tool.versao,
            metodo: "tools/call",
            categoria: tool.categoria,
            idAgenteVersao: agente.versaoId,
            tipoRecurso: mutacao?.tipoRecurso ?? tool.dominio,
            idRecurso: mutacao?.idRecurso ?? null,
            decisao: decisao?.permitido ? "PERMITIDA" : "NEGADA",
            resumo: mutacao?.argumentos ?? null,
          };

          const finalizarSimples = async (
            operacao: () => Promise<ResultadoToolMcp>,
          ): Promise<CallToolResult> => {
            await dependencias.auditoria.registrar(contexto, {
              ...auditoria,
              decisao: decisao?.permitido ? "PERMITIDA" : "NEGADA",
              resultado: "INICIADA",
              iniciadoEm,
              finalizadoEm: null,
            });
            let resultado: ResultadoToolMcp;
            try {
              resultado = await operacao();
            } catch (erro) {
              resultado = erroComoResultado(erro);
            }
            await dependencias.auditoria.registrar(contexto, {
              ...auditoria,
              decisao: decisao?.permitido ? "PERMITIDA" : "NEGADA",
              resultado: resultado.ok
                ? "SUCESSO"
                : resultado.codigo === "ERRO_INTERNO" ? "ERRO" : "NEGADA",
              codigoErro: resultado.ok ? null : resultado.codigo,
              iniciadoEm,
              finalizadoEm: new Date(),
            });
            return respostaTool(resultado, contexto.correlation_id);
          };

          if (decisao?.permitido && mutacao) {
            let limite;
            try {
              limite = await dependencias.rateLimit.consumir({
                idChaveApi: contexto.id_chave_api!,
                categoria: tool.categoria,
              });
            } catch (erro) {
              return finalizarSimples(async () => erroComoResultado(erro));
            }
            if (!limite.permitido) {
              retryAfterSegundos = limite.retryAfterSegundos;
              return finalizarSimples(async () => falhaTool(
                "RATE_LIMIT_EXCEDIDO",
                "Limite de requisições excedido.",
                {
                  retryAfterSegundos: limite.retryAfterSegundos,
                  limite: limite.limite,
                },
              ));
            }

            try {
              const resultado = await dependencias.auditoria.executarMutacao(
                contexto,
                { ...auditoria, iniciadoEm },
                async (tx) => {
                  const idempotente = await dependencias.idempotencia.executar(
                    tx,
                    contexto,
                    {
                      chave: mutacao.chaveIdempotencia,
                      operacao: {
                        tool: tool.nome,
                        versaoTool: tool.versao,
                        idAgente: agente.id,
                        idAgenteVersao: agente.versaoId,
                        argumentos: mutacao.argumentos,
                      },
                    },
                    async () => {
                      if (aprovacaoId) {
                        await dependencias.aprovacao.consumir(tx, contexto, {
                          ...mutacao,
                          aprovacaoId,
                        });
                      }
                      return executarToolMcp({
                        registro: dependencias.registro,
                        nome: tool.nome,
                        contexto,
                        args: validacao.data,
                      });
                    },
                  );
                  return idempotente.resultado;
                },
              );
              return respostaTool(resultado, contexto.correlation_id);
            } catch (erro) {
              return respostaTool(
                erroComoResultado(erro),
                contexto.correlation_id,
              );
            }
          }

          return finalizarSimples(async () => {
            if (!validacao.success) {
              return executarToolMcp({
                registro: dependencias.registro,
                nome: tool.nome,
                contexto,
                args,
              });
            }
            if (tool.categoria !== "read" && !mutacao) {
              return falhaTool(
                "VALIDACAO",
                "Mutações exigem chave_idempotencia UUID.",
                { campo: "chave_idempotencia" },
              );
            }
            if (!decisao?.permitido) {
              return falhaTool(
                decisao?.motivo ?? "SEM_PERMISSAO",
                "Execução da tool negada.",
              );
            }

            const limite = await dependencias.rateLimit.consumir({
              idChaveApi: contexto.id_chave_api!,
              categoria: tool.categoria,
            });
            if (!limite.permitido) {
              retryAfterSegundos = limite.retryAfterSegundos;
              return falhaTool(
                "RATE_LIMIT_EXCEDIDO",
                "Limite de requisições excedido.",
                {
                  retryAfterSegundos: limite.retryAfterSegundos,
                  limite: limite.limite,
                },
              );
            }
            return executarToolMcp({
              registro: dependencias.registro,
              nome: tool.nome,
              contexto,
              args: validacao.data,
            });
          });
        };
        chamadas.set(tool.nome, executarChamada);
        server.registerTool(
          tool.nome,
          { description: tool.descricao, inputSchema: definicao.schema, annotations: anotacoesTool(tool) },
          executarChamada,
        );
      }
    }
    server.server.removeRequestHandler("tools/call");
    server.server.setRequestHandler("tools/call", async (request) => {
      const executar = chamadas.get(request.params.name);
      if (!executar) {
        return respostaTool({
          ok: false,
          codigo: "NAO_ENCONTRADO",
          erro: agente ? "Tool não encontrada." : "Agente MCP inválido ou não selecionado.",
        }, contexto.correlation_id);
      }
      return executar(request.params.arguments ?? {});
    });

    const limiteBody = Number(ambiente.MCP_MAX_BODY_BYTES ?? 15 * 1024 * 1024);
    let sessaoCriada: SessaoMcp | null = null;
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: inicializando ? () => randomUUID() : undefined,
      enableJsonResponse: true,
      maxRequestBodySize: limiteBody,
      onsessioninitialized: inicializando
        ? (id) => {
            if (!sessaoCriada) return;
            sessaoCriada.ultimaAtividade = Date.now();
            sessoes.set(id, sessaoCriada);
          }
        : undefined,
      onsessionclosed: inicializando
        ? (id) => {
            sessoes.delete(id);
          }
        : undefined,
    });

    await server.connect(transport);
    sessaoCriada = {
      transport,
      server,
      contexto,
      fingerprint,
      ultimaAtividade: Date.now(),
      obterRetryAfter: () => retryAfterSegundos,
      limparRetryAfter: () => {
        retryAfterSegundos = null;
      },
    };
    try {
      const response = await transport.handleRequest(requisicao);
      return respostaComRetryAfter(
        response,
        sessaoCriada.obterRetryAfter(),
        correlationId,
      );
    } finally {
      if (!inicializando || !transport.sessionId) {
        await server.close();
      }
    }
  };
}
