import { z } from "zod/v4";
import { CATALOGO_MCP, obterDefinicaoTool } from "@/lib/mcp/catalogo";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import { executarEmDryRunPrisma } from "@/lib/prisma";

export type HandlerMcp = (
  contexto: ContextoOperacao,
  args: unknown,
) => Promise<ResultadoOperacao<unknown>> | ResultadoOperacao<unknown>;

export type FonteRegistroMcp = {
  schemas: Record<string, z.ZodTypeAny>;
  handlers: Record<string, HandlerMcp>;
  /** Somente handlers auditados como transacionais e sem efeitos não suprimidos. */
  dryRun?: readonly string[];
};

export type RegistroMcp = Record<string, {
  schema: z.ZodTypeAny;
  executar: HandlerMcp;
  executarDryRun?: HandlerMcp;
}>;

export function argumentosDeNegocio(args: unknown): unknown {
  if (!args || typeof args !== "object" || Array.isArray(args)) return args;
  return Object.fromEntries(
    Object.entries(args).filter(
      ([campo]) => campo !== "chave_idempotencia" && campo !== "aprovacao_id",
    ),
  );
}

export function comporRegistroMcp(
  fontes: FonteRegistroMcp[],
  exigirCoberturaCompleta = false,
): RegistroMcp {
  const registro: RegistroMcp = {};

  for (const fonte of fontes) {
    const nomes = new Set([
      ...Object.keys(fonte.schemas),
      ...Object.keys(fonte.handlers),
    ]);

    for (const nome of nomes) {
      if (registro[nome]) throw new Error(`Tool MCP duplicada: ${nome}`);
      if (!obterDefinicaoTool(nome)) {
        throw new Error(`Tool MCP fora da allowlist: ${nome}`);
      }

      const schema = fonte.schemas[nome];
      const executar = fonte.handlers[nome];
      if (!schema) throw new Error(`Schema ausente para tool MCP: ${nome}`);
      if (!executar) throw new Error(`Handler ausente para tool MCP: ${nome}`);
      registro[nome] = {
        schema,
        executar,
        ...(fonte.dryRun?.includes(nome) ? { executarDryRun: executar } : {}),
      };
    }
  }

  if (exigirCoberturaCompleta) {
    const ausentes = CATALOGO_MCP.filter((tool) => !registro[tool.nome]);
    if (ausentes.length > 0) {
      throw new Error(
        `Catálogo MCP incompleto: ${ausentes.length} tool(s) ausente(s): ${ausentes.map((tool) => tool.nome).join(", ")}`,
      );
    }
  }

  return registro;
}

export async function executarToolMcp({
  registro,
  nome,
  contexto,
  args,
  dryRun = false,
}: {
  registro: RegistroMcp;
  nome: string;
  contexto: ContextoOperacao;
  args: unknown;
  dryRun?: boolean;
}): Promise<ResultadoOperacao<unknown>> {
  const definicao = registro[nome];
  if (!definicao) {
    return { ok: false, codigo: "NAO_ENCONTRADO", erro: "Tool não encontrada." };
  }

  const tool = obterDefinicaoTool(nome);
  if (!tool?.perfisPermitidos.includes(contexto.perfil)) {
    return { ok: false, codigo: "SEM_PERMISSAO", erro: "Sem permissão." };
  }

  const validacao = definicao.schema.safeParse(argumentosDeNegocio(args));
  if (!validacao.success) {
    const issue = validacao.error.issues[0];
    return {
      ok: false,
      codigo: "VALIDACAO",
      erro: issue?.message ?? "Argumentos inválidos.",
      detalhes: { campo: issue?.path.join(".") ?? null },
    };
  }

  if (!dryRun) return definicao.executar(contexto, validacao.data);
  if (tool.categoria === "read") {
    return { ok: false, codigo: "VALIDACAO", erro: "Dry-run é aplicável somente a escritas." };
  }
  if (!definicao.executarDryRun) {
    return {
      ok: false,
      codigo: "CONFLITO",
      erro: "Esta operação não pode ser executada em dry-run com segurança comprovada.",
    };
  }

  return executarEmDryRunPrisma(() => definicao.executarDryRun!({
    ...contexto,
    dry_run: true,
    permitir_outbound_whatsapp: false,
  }, validacao.data));
}
