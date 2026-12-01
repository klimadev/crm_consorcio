import type { Prisma } from "@prisma/client";
import type { ResultadoOperacao } from "@/lib/dominio";
import {
  consumirAprovacaoMcp,
  solicitarAprovacaoMcp,
  type DadosAprovacaoMcp,
} from "@/lib/mcp/aprovacao";
import {
  executarMutacaoAuditada,
  registrarAuditoriaMcp,
  type DadosAuditoriaMcp,
} from "@/lib/mcp/auditoria";
import { obterDefinicaoTool } from "@/lib/mcp/catalogo";
import { ErroPersistenciaMcp } from "@/lib/mcp/erros";
import { executarComIdempotenciaMcp } from "@/lib/mcp/idempotencia";
import { REGISTRO_MCP } from "@/lib/mcp/registro-completo";
import { executarToolMcp } from "@/lib/mcp/registro";
import {
  conflito,
  erroInterno,
  naoEncontrado,
  semPermissao,
  validacao,
} from "@/lib/resultado-operacao";
import type { ChamadaTesteAgente, PortaTesteAgente } from "./teste";

function dadosAuditoria(chamada: ChamadaTesteAgente): DadosAuditoriaMcp {
  const autonomia = chamada.autonomia ?? "APROVAR";
  let decisao: DadosAuditoriaMcp["decisao"] = "PERMITIDA";
  if (chamada.dryRun && autonomia === "APROVAR") {
    decisao = "APROVACAO_NECESSARIA";
  }
  return {
    tool: chamada.nome,
    versaoTool: chamada.versao,
    metodo: "agentes/teste",
    categoria: chamada.categoria,
    idAgenteVersao: chamada.idAgenteVersao,
    decisao,
    dryRun: chamada.dryRun,
  };
}

function erroComoResultado(erro: unknown): ResultadoOperacao<unknown> {
  if (erro instanceof ErroPersistenciaMcp) {
    const codigo = erro.status === 400
      ? "VALIDACAO"
      : erro.status === 401 || erro.status === 403
        ? "SEM_PERMISSAO"
        : erro.status === 404
          ? "NAO_ENCONTRADO"
          : erro.status === 409
            ? "CONFLITO"
            : "ERRO_INTERNO";
    return {
      ok: false,
      codigo,
      erro: erro.message,
      detalhes: { codigo_mcp: erro.codigo },
    };
  }
  return erroInterno("Erro ao executar a tool no teste do agente.");
}

function dadosAprovacao(chamada: ChamadaTesteAgente): DadosAprovacaoMcp | null {
  const tool = obterDefinicaoTool(chamada.nome);
  if (!tool || !chamada.idAgenteVersao || !chamada.chaveIdempotencia) return null;
  return {
    idAgenteVersao: chamada.idAgenteVersao,
    tool: chamada.nome,
    versaoTool: chamada.versao,
    tipoRecurso: tool.dominio,
    idRecurso: typeof chamada.argumentos.id === "string" ? chamada.argumentos.id : null,
    chaveIdempotencia: chamada.chaveIdempotencia,
    argumentos: chamada.argumentos,
    resumoRedigido: `${tool.descricao} Teste manual de agente.`,
  };
}

async function executarComAuditoriaSimples(
  chamada: ChamadaTesteAgente,
): Promise<ResultadoOperacao<unknown>> {
  const auditoria = dadosAuditoria(chamada);
  const iniciadoEm = new Date();
  await registrarAuditoriaMcp(chamada.contexto, {
    ...auditoria,
    resultado: "INICIADA",
    iniciadoEm,
    finalizadoEm: null,
  });

  let resultado: ResultadoOperacao<unknown>;
  try {
    resultado = await executarToolMcp({
      registro: REGISTRO_MCP,
      nome: chamada.nome,
      contexto: chamada.contexto,
      args: chamada.argumentos,
      dryRun: chamada.dryRun,
    });
  } catch (erro) {
    resultado = erroComoResultado(erro);
  }

  await registrarAuditoriaMcp(chamada.contexto, {
    ...auditoria,
    resultado: resultado.ok
      ? "SUCESSO"
      : resultado.codigo === "ERRO_INTERNO" ? "ERRO" : "NEGADA",
    codigoErro: resultado.ok ? null : resultado.codigo,
    iniciadoEm,
    finalizadoEm: new Date(),
  });
  return resultado;
}

async function executarEscritaReal(
  chamada: ChamadaTesteAgente,
): Promise<ResultadoOperacao<unknown>> {
  if (!chamada.dryRun && !chamada.chaveIdempotencia) {
    return validacao("Execução real exige idempotência.");
  }
  if (!chamada.dryRun && !chamada.contexto.id_chave_api) {
    return semPermissao("Execução real exige uma API key vinculada ao fluxo MCP.");
  }
  if (!chamada.dryRun && !chamada.idAgenteVersao) {
    return conflito("Execução real exige uma versão publicada do agente.");
  }

  const aprovacao = dadosAprovacao(chamada);
  if (!chamada.dryRun && !aprovacao) return naoEncontrado("Tool não encontrada.");

  const autonomia = chamada.autonomia ?? "APROVAR";
  if (!chamada.dryRun && autonomia === "AUTONOMA") {
    // Autonomy is AUTONOMA - skip approval and execute directly
    return executarMutacaoAuditada(
      chamada.contexto,
      dadosAuditoria(chamada),
      async (tx: Prisma.TransactionClient) => {
        const executarDominio = async () => {
          return executarToolMcp({
            registro: REGISTRO_MCP,
            nome: chamada.nome,
            contexto: chamada.contexto,
            args: chamada.argumentos,
            dryRun: chamada.dryRun,
          });
        };
        if (!chamada.chaveIdempotencia || !chamada.contexto.id_chave_api) {
          return executarDominio();
        }
        const idempotente = await executarComIdempotenciaMcp(
          tx,
          chamada.contexto,
          {
            chave: chamada.chaveIdempotencia,
            operacao: {
              tool: chamada.nome,
              versaoTool: chamada.versao,
              idAgente: chamada.contexto.id_agente,
              idAgenteVersao: chamada.idAgenteVersao,
              argumentos: chamada.argumentos,
            },
          },
          executarDominio,
        );
        return idempotente.resultado;
      },
      { dryRun: chamada.dryRun },
    );
  }

  // Autonomy requires approval - check if we have existing approval
  if (!chamada.dryRun && autonomia === "APROVAR") {
    if (chamada.aprovacaoId) {
      // Has existing approval - proceed to execute with approval consumption
      // This will be handled in the try block below
    } else {
      // No approval - request it
      const solicitacao = await solicitarAprovacaoMcp(chamada.contexto, aprovacao!);
      return {
        ok: false,
        codigo: "APROVACAO_NECESSARIA",
        erro: "Aprovação necessária para executar esta operação.",
        detalhes: { solicitacao_id: solicitacao.id },
      };
    }
  }

  try {
    const resultado = await executarMutacaoAuditada(
      chamada.contexto,
      dadosAuditoria(chamada),
      async (tx: Prisma.TransactionClient) => {
        const executarDominio = async () => {
          if (chamada.aprovacaoId && aprovacao) {
            await consumirAprovacaoMcp(tx, chamada.contexto, {
              ...aprovacao,
              aprovacaoId: chamada.aprovacaoId,
            });
          }
          return executarToolMcp({
            registro: REGISTRO_MCP,
            nome: chamada.nome,
            contexto: chamada.contexto,
            args: chamada.argumentos,
            dryRun: chamada.dryRun,
          });
        };
        if (!chamada.chaveIdempotencia || !chamada.contexto.id_chave_api) {
          return executarDominio();
        }
        const idempotente = await executarComIdempotenciaMcp(
          tx,
          chamada.contexto,
          {
            chave: chamada.chaveIdempotencia,
            operacao: {
              tool: chamada.nome,
              versaoTool: chamada.versao,
              idAgente: chamada.contexto.id_agente,
              idAgenteVersao: chamada.idAgenteVersao,
              argumentos: chamada.argumentos,
            },
          },
          executarDominio,
        );
        return idempotente.resultado;
      },
      { dryRun: chamada.dryRun },
    );
    return resultado;
  } catch (erro) {
    return erroComoResultado(erro);
  }
}

export function criarPortaTesteAgente(): PortaTesteAgente {
  return {
    executar(chamada) {
      return chamada.categoria === "read"
        ? executarComAuditoriaSimples(chamada)
        : executarEscritaReal(chamada);
    },
  };
}

