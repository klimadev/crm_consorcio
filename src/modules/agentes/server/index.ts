import { criarPortaTesteAgente } from "./porta-teste";
import { configurarPortaTesteAgente } from "./teste";

configurarPortaTesteAgente(criarPortaTesteAgente());

export {
  atualizarAgente,
  autonomiaDoAgente,
  buscarAgenteVisivel,
  criarAgente,
  excluirAgente,
  listarAgentes,
  obterAgente,
  publicarAgente,
  toolsDoAgente,
} from "./operacoes";
export type {
  AgenteResposta,
  AgenteRow,
  PublicacaoAgenteResposta,
} from "./operacoes";
export {
  configurarPortaTesteAgente,
  schemaTesteAgente,
  testarAgente,
  testarAgenteRegistrado,
} from "./teste";
export type {
  ChamadaTesteAgente,
  EntradaTesteAgente,
  PortaTesteAgente,
  ResultadoTesteAgente,
} from "./teste";
