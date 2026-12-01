import type { SessaoToken } from "@/lib/tipos";
import { contextoWebDaSessao } from "@/lib/contexto-operacao";

export function contextoWebLeads(sessao: SessaoToken) {
  return contextoWebDaSessao(sessao, {
    id: sessao.id_usuario,
    tipo: sessao.perfil === "EMPRESA" ? "CONTA_EMPRESA" : "FUNCIONARIO",
  });
}

export function entradaComParametros(
  entrada: unknown,
  parametros: Record<string, string>,
): Record<string, unknown> {
  return typeof entrada === "object" && entrada !== null && !Array.isArray(entrada)
    ? { ...entrada, ...parametros }
    : parametros;
}
