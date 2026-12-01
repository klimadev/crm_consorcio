import { metasOperacoes, schemaCriarMeta, schemaEditarMeta, schemaIdMeta, schemaListarMetas, schemaRankingMetas } from "@/modules/metas/server/operacoes";
import { z } from "zod";

export const schemasMetas = {
  crm_goals_list: schemaListarMetas,
  crm_goal_progress: schemaIdMeta,
  crm_goals_ranking: schemaRankingMetas,
  crm_goal_create: schemaCriarMeta,
  crm_goal_update: schemaEditarMeta.extend({ id: z.string().uuid("Meta invalida.").describe("UUID da meta.") }),
  crm_goal_deactivate: schemaIdMeta,
};

export const handlersMetas = {
  crm_goals_list: metasOperacoes.listar.executar,
  crm_goal_progress: metasOperacoes.progresso.executar,
  crm_goals_ranking: metasOperacoes.ranking.executar,
  crm_goal_create: metasOperacoes.criar.executar,
  crm_goal_update: metasOperacoes.atualizar.executar,
  crm_goal_deactivate: metasOperacoes.desativar.executar,
};
