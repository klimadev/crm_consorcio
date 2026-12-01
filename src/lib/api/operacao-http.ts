import type { ContextoOperacao } from "@/lib/dominio";
import type { SessaoToken } from "@/lib/tipos";
import { contextoWebDaSessao } from "@/lib/contexto-operacao";

export { responderResultado as respostaOperacao } from "@/lib/api/resultado-operacao";
export { erroInterno, semPermissao, validacao } from "@/lib/resultado-operacao";

export function contextoHttp(sessao: SessaoToken): ContextoOperacao {
  return contextoWebDaSessao(sessao, {
    id: sessao.id_usuario,
    tipo: sessao.perfil === "EMPRESA" ? "CONTA_EMPRESA" : "FUNCIONARIO",
  });
}
