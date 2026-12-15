import { desempenhoOperacoes, schemaHistoricoDesempenho } from "@/modules/desempenho/server/operacoes";

export const schemasDesempenho = { crm_performance_history: schemaHistoricoDesempenho };
export const handlersDesempenho = { crm_performance_history: desempenhoOperacoes.historico.executar };
