import { z } from "zod";
import type { ContextoOperacao, ResultadoOperacao } from "@/lib/dominio";
import type { DefinicaoToolMcp } from "@/lib/mcp/catalogo";
import { obterDefinicaoTool } from "@/lib/mcp/catalogo";
import { redigirDadosSensiveis } from "@/lib/mcp/auditoria";
import { mensagemErroValidacao } from "@/lib/validacoes";
import {
  erroInterno,
  naoEncontrado,
  semPermissao,
  validacao,
} from "@/lib/resultado-operacao";
import type { ResultadoTeste } from "../types";
import {
  buscarAgenteVisivel,
  toolsDoAgente,
} from "./operacoes";

export const schemaTesteAgente = z.object({
  tool: z.string().trim().min(1),
  argumentos: z.record(z.string(), z.unknown()),
  dry_run: z.boolean(),
  confirmar_destrutiva: z.boolean().optional(),
  chave_idempotencia: z.string().uuid().optional(),
  aprovacao_id: z.string().trim().min(1).optional(),
}).strict();

export type EntradaTesteAgente = z.infer<typeof schemaTesteAgente>;

export type ChamadaTesteAgente = {
  contexto: ContextoOperacao;
  nome: string;
  versao: number;
  categoria: DefinicaoToolMcp["categoria"];
  argumentos: Record<string, unknown>;
  dryRun: boolean;
  chaveIdempotencia?: string;
  aprovacaoId?: string;
  idAgenteVersao: string | null;
  autonomia?: "AUTONOMA" | "APROVAR";
};

/**
 * Porta do registry MCP. Leituras usam o handler registrado. Escritas com dryRun
 * devem executar em transação revertida, sem arquivos, cache ou efeitos externos;
 * escritas reais seguem aprovação e idempotência normais do MCP.
 */
export type PortaTesteAgente = {
  executar(chamada: ChamadaTesteAgente): Promise<ResultadoOperacao<unknown>>;
};

export type ResultadoTesteAgente = ResultadoOperacao<{ teste: ResultadoTeste }>;

let portaConfigurada: PortaTesteAgente | null = null;

export function configurarPortaTesteAgente(porta: PortaTesteAgente | null) {
  portaConfigurada = porta;
}

export async function testarAgente(
  contexto: ContextoOperacao,
  id: string,
  entrada: unknown,
  porta: PortaTesteAgente,
): Promise<ResultadoTesteAgente> {
  const parsed = schemaTesteAgente.safeParse(entrada);
  if (!parsed.success) return validacao(mensagemErroValidacao(parsed.error));

  try {
    const agente = await buscarAgenteVisivel(contexto, id);
    if (!agente) return naoEncontrado("Agente não encontrado.");

    const definicao = obterDefinicaoTool(parsed.data.tool);
    const permitidaNoAgente = toolsDoAgente(agente.tools_json).some((tool) =>
      tool.nome === parsed.data.tool && tool.versao === definicao?.versao
    );
    if (!definicao || !permitidaNoAgente || !definicao.perfisPermitidos.includes(contexto.perfil)) {
      return semPermissao("Tool não permitida para este agente ou titular.");
    }

    const escrita = definicao.categoria !== "read";
    if (!parsed.data.dry_run && escrita && !parsed.data.chave_idempotencia) {
      return validacao("Execução real de escrita exige chave_idempotencia.");
    }
    if (definicao.categoria === "destructive") {
      if (!parsed.data.confirmar_destrutiva) {
        return validacao("Confirme explicitamente o teste da operação destrutiva.");
      }
      if (!parsed.data.dry_run) {
        return validacao("Operações destrutivas só podem ser testadas em dry-run.");
      }
    }

    const contextoExecucao: ContextoOperacao = {
      ...contexto,
      id_agente: agente.id,
      permitir_outbound_whatsapp: false,
    };
    const resultado = await porta.executar({
      contexto: contextoExecucao,
      nome: definicao.nome,
      versao: definicao.versao,
      categoria: definicao.categoria,
      argumentos: parsed.data.argumentos,
      dryRun: escrita && parsed.data.dry_run,
      chaveIdempotencia: parsed.data.chave_idempotencia,
      aprovacaoId: parsed.data.aprovacao_id,
      idAgenteVersao: agente.versao_publicada_id,
    });
    const codigoErro = resultado.ok ? undefined : resultado.codigo;
    const resultadoTeste = resultado.ok
      ? "SUCESSO"
      : codigoErro === "APROVACAO_NECESSARIA"
        ? "APROVACAO_NECESSARIA"
        : "ERRO";

    const autonomia = JSON.parse(agente.autonomia);
    const decisao = escrita ? (autonomia.write === "AUTONOMA" ? "AUTONOMA" : "APROVAR") : "AUTONOMA";

    return {
      ok: true,
      dados: {
        teste: {
          tool: definicao.nome,
          dry_run: parsed.data.dry_run,
          resultado: resultadoTeste,
          decisao,
          detalhes: redigirDadosSensiveis(
            resultado.ok
              ? resultado.dados
              : { erro: resultado.erro, ...resultado.detalhes },
          ),
          correlation_id: contexto.correlation_id,
          codigo_erro: codigoErro,
        },
      },
    };
  } catch {
    return erroInterno("Erro ao testar agente.");
  }
}

/** Retorna null até o registry real ser configurado; nunca simula execução. */
export async function testarAgenteRegistrado(
  contexto: ContextoOperacao,
  id: string,
  entrada: unknown,
): Promise<ResultadoTesteAgente | null> {
  if (!portaConfigurada) return null;
  return testarAgente(contexto, id, entrada, portaConfigurada);
}
