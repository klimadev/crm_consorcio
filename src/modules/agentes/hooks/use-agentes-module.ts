"use client";

import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { PRESETS_AGENTES, type PresetAgente } from "@/lib/agentes/presets";
import { CATALOGO_MCP, listarToolsParaPerfil, obterDefinicaoTool, type DefinicaoToolMcp } from "@/lib/mcp/catalogo";
import { useToast } from "@/components/ui/toast";
import * as api from "../api";
import type {
  Agente,
  AgenteEntrada,
  ChaveApi,
  ChaveApiCriada,
  ChaveApiEntrada,
  DraftAgente,
  EventoAuditoria,
  FiltrosAuditoria,
  FiltrosCatalogo,
  ItemCatalogo,
  ModuloAgentesProps,
  Paginacao,
  ResultadoTeste,
  SecaoAgentes,
  StatusMcp,
} from "../types";
import { parseArgumentosJson } from "../utils";

const FILTROS_INICIAIS: FiltrosCatalogo = { busca: "", categoria: "todas", estado: "todos", origem: "todos" };
const FILTROS_AUDITORIA_INICIAIS: FiltrosAuditoria = { agente_id: "", tool: "", resultado: "", de: "", ate: "", pagina: 1 };
const PAGINACAO_INICIAL: Paginacao = { pagina: 1, total_paginas: 1, total: 0 };

function draftDeAgente(agente: Agente): DraftAgente {
  const { id, nome, descricao, instrucoes, modelo_recomendado, tools, autonomia, modo, visibilidade, estado } = agente;
  return { id, nome, descricao, instrucoes, modelo_recomendado, tools: tools.map((tool) => ({ ...tool })), autonomia: { ...autonomia }, modo, visibilidade, preset_id: agente.preset_id, estado };
}

function entradaDeDraft(draft: DraftAgente): AgenteEntrada {
  return {
    nome: draft.nome.trim(),
    descricao: draft.descricao.trim(),
    instrucoes: draft.instrucoes.trim(),
    modelo_recomendado: draft.modelo_recomendado.trim(),
    tools: draft.tools,
    autonomia: draft.autonomia,
    modo: draft.modo,
    visibilidade: draft.visibilidade,
    preset_id: draft.preset_id,
  };
}

function draftDePreset(preset: PresetAgente, perfil: ModuloAgentesProps["perfil"]): DraftAgente {
  const permitidas = new Set(listarToolsParaPerfil(perfil).map((tool) => tool.nome));
  const toolsFiltradas = preset.tools.filter((tool) => permitidas.has(tool.nome));
  return {
    id: null,
    nome: preset.nome,
    descricao: preset.descricao,
    instrucoes: preset.instrucoes,
    modelo_recomendado: preset.modeloRecomendado,
    tools: toolsFiltradas,
    autonomia: { ...preset.autonomia },
    modo: preset.modo,
    visibilidade: "PESSOAL",
    preset_id: preset.id,
    estado: "RASCUNHO",
  };
}

export function useAgentesModule({ perfil, statusMcp }: ModuloAgentesProps): UseAgentesModuleReturn {
  const { addToast } = useToast();
  const [secao, setSecao] = useState<SecaoAgentes>("chaves");
  const [agentes, setAgentes] = useState<Agente[]>([]);
  const [chaves, setChaves] = useState<ChaveApi[]>([]);
  const [eventos, setEventos] = useState<EventoAuditoria[]>([]);
  const [paginacao, setPaginacao] = useState(PAGINACAO_INICIAL);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftAgente | null>(null);
  const [alterado, setAlterado] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [publicando, setPublicando] = useState(false);
  const [operacaoChave, setOperacaoChave] = useState<string | null>(null);
  const [segredo, setSegredo] = useState<ChaveApiCriada | null>(null);
  const [filtros, setFiltros] = useState(FILTROS_INICIAIS);
  const [filtrosAuditoria, setFiltrosAuditoria] = useState(FILTROS_AUDITORIA_INICIAIS);
  const [carregandoHistorico, setCarregandoHistorico] = useState(false);
  const [toolTeste, setToolTeste] = useState("");
  const [argumentosTeste, setArgumentosTeste] = useState("{}");
  const [testando, setTestando] = useState<"dry" | "real" | null>(null);
  const [resultadoTeste, setResultadoTeste] = useState<ResultadoTeste | null>(null);
  const [erroTeste, setErroTeste] = useState<{ mensagem: string; codigo?: string; correlationId?: string } | null>(null);

  const tools = useMemo(() => listarToolsParaPerfil(perfil), [perfil]);
  const agenteSelecionado = draft?.id ? agentes.find((agente) => agente.id === draft.id) ?? null : null;
  const toolsDoAgente = useMemo(() => tools.filter((tool) => draft?.tools.some((selecionada) => selecionada.nome === tool.nome)), [draft?.tools, tools]);

  const carregarHistorico = useCallback(async (novosFiltros: FiltrosAuditoria) => {
    setCarregandoHistorico(true);
    const resultado = await api.listarAuditoria(novosFiltros);
    if (resultado.ok) {
      setEventos(resultado.dados.eventos);
      setPaginacao(resultado.dados.paginacao);
    } else {
      addToast({ type: "error", title: "Histórico indisponível", description: resultado.erro });
    }
    setCarregandoHistorico(false);
  }, [addToast]);

  const carregar = useCallback(async () => {
    setCarregando(true);
    setErro(null);
    const [resultadoAgentes, resultadoChaves] = await Promise.all([api.listarAgentes(), api.listarChavesApi()]);
    const erros: string[] = [];
    if (resultadoAgentes.ok) setAgentes(resultadoAgentes.dados.agentes);
    else erros.push(resultadoAgentes.erro);
    if (resultadoChaves.ok) setChaves(resultadoChaves.dados.chaves);
    else erros.push(resultadoChaves.erro);
    if (erros.length) setErro(erros.join(" "));
    setCarregando(false);
    void carregarHistorico(FILTROS_AUDITORIA_INICIAIS);
  }, [carregarHistorico]);

  useEffect(() => { void carregar(); }, [carregar]);

  const catalogo = useMemo<ItemCatalogo[]>(() => {
    const instalados = new Set(agentes.map((agente) => agente.preset_id).filter(Boolean));
    const itens: ItemCatalogo[] = [
      ...agentes.map((agente): ItemCatalogo => ({ tipo: "agente", id: agente.id, nome: agente.nome, descricao: agente.descricao, tools: agente.tools, estado: agente.estado, publicado_em: agente.publicado_em, agente })),
      ...PRESETS_AGENTES.filter((preset) => !instalados.has(preset.id)).map((preset): ItemCatalogo => ({ tipo: "preset", id: preset.id, nome: preset.nome, descricao: preset.descricao, tools: [...preset.tools], estado: "NAO_INSTALADO", publicado_em: null, preset })),
    ];
    const busca = filtros.busca.trim().toLocaleLowerCase("pt-BR");
    return itens.filter((item) => {
      if (busca && !`${item.nome} ${item.descricao} ${item.tools.map((tool) => tool.nome).join(" ")}`.toLocaleLowerCase("pt-BR").includes(busca)) return false;
      if (filtros.estado !== "todos" && item.estado !== filtros.estado) return false;
      const dePreset = item.tipo === "preset" || Boolean(item.agente.preset_id);
      if (filtros.origem === "presets" && !dePreset) return false;
      if (filtros.origem === "personalizados" && dePreset) return false;
      if (filtros.categoria !== "todas" && !item.tools.some((tool) => obterDefinicaoTool(tool.nome)?.categoria === filtros.categoria)) return false;
      return true;
    });
  }, [agentes, filtros]);

  const abrirAgente = useCallback((agente: Agente) => {
    setDraft(draftDeAgente(agente));
    setAlterado(false);
    setResultadoTeste(null);
    setErroTeste(null);
    setToolTeste(agente.tools[0]?.nome ?? "");
    setSecao("editor");
  }, []);

  const abrirPreset = useCallback((preset: PresetAgente) => {
    setDraft(draftDePreset(preset, perfil));
    setAlterado(true);
    setSecao("editor");
  }, [perfil]);

  const criarPersonalizado = useCallback(() => {
    setDraft({ id: null, nome: "", descricao: "", instrucoes: "", modelo_recomendado: "gpt-4o-mini", tools: [], autonomia: {}, modo: "SELECAO", visibilidade: "PESSOAL", preset_id: null, estado: "RASCUNHO" });
    setAlterado(true);
    setSecao("editor");
  }, []);

  const atualizarDraft = useCallback((dados: Partial<DraftAgente>) => {
    setDraft((atual) => atual ? { ...atual, ...dados } : atual);
    setAlterado(true);
  }, []);

  const alternarTool = useCallback((nome: string, selecionada: boolean) => {
    const definicao = CATALOGO_MCP.find((tool) => tool.nome === nome);
    if (!definicao) return;
    setDraft((atual) => atual ? { ...atual, tools: selecionada ? [...atual.tools.filter((tool) => tool.nome !== nome), { nome, versao: definicao.versao }] : atual.tools.filter((tool) => tool.nome !== nome) } : atual);
    setAlterado(true);
  }, []);

  const salvar = useCallback(async () => {
    if (!draft) return null;
    if (!draft.nome.trim() || !draft.instrucoes.trim()) {
      addToast({ type: "warning", title: "Complete o rascunho", description: "Nome e instruções são obrigatórios." });
      return null;
    }
    setSalvando(true);
    const payload = entradaDeDraft(draft);
    const resultado = draft.id ? await api.atualizarAgente(draft.id, payload) : await api.criarAgente(payload);
    setSalvando(false);
    if (!resultado.ok) {
      addToast({ type: "error", title: "Rascunho não salvo", description: resultado.erro });
      return null;
    }
    const agente = resultado.dados.agente;
    setAgentes((atual) => [...atual.filter((item) => item.id !== agente.id), agente]);
    setDraft(draftDeAgente(agente));
    setAlterado(false);
    addToast({ type: "success", title: "Rascunho salvo", description: "A versão publicada não foi alterada." });
    return agente;
  }, [addToast, draft]);

  const publicar = useCallback(async () => {
    const agente = await salvar();
    if (!agente) return false;
    setPublicando(true);
    const resultado = await api.publicarAgente(agente.id);
    setPublicando(false);
    if (!resultado.ok) {
      addToast({ type: "error", title: "Publicação não concluída", description: resultado.erro });
      return false;
    }
    setAgentes((atual) => atual.map((item) => item.id === agente.id ? resultado.dados.agente : item));
    setDraft(draftDeAgente(resultado.dados.agente));
    setAlterado(false);
    addToast({ type: "success", title: `Versão ${resultado.dados.versao} publicada`, description: "O snapshot está disponível para clientes MCP autorizados." });
    return true;
  }, [addToast, salvar]);

  const alternarEstado = useCallback(async (agente: Agente) => {
    const estado = agente.estado === "INATIVO" ? "PUBLICADO" : "INATIVO";
    const anterior = agentes;
    setAgentes((atual) => atual.map((item) => item.id === agente.id ? { ...item, estado } : item));
    const resultado = await api.alterarEstadoAgente(agente.id, estado);
    if (!resultado.ok) {
      setAgentes(anterior);
      addToast({ type: "error", title: "Estado não alterado", description: resultado.erro });
      return;
    }
    setAgentes((atual) => atual.map((item) => item.id === agente.id ? resultado.dados.agente : item));
    addToast({ type: "success", title: estado === "INATIVO" ? "Agente desativado" : "Agente reativado" });
  }, [addToast, agentes]);

  const guardarSegredo = useCallback((resultado: ChaveApiCriada) => {
    setChaves((atual) => [resultado.chave, ...atual.filter((chave) => chave.id !== resultado.chave.id)]);
    setSegredo(resultado);
  }, []);

  const criarChave = useCallback(async (entrada: ChaveApiEntrada) => {
    setOperacaoChave("nova");
    const resultado = await api.criarChaveApi(entrada);
    setOperacaoChave(null);
    if (!resultado.ok) {
      addToast({ type: "error", title: "API key não criada", description: resultado.erro });
      return false;
    }
    guardarSegredo(resultado.dados);
    return true;
  }, [addToast, guardarSegredo]);

  const renomearChave = useCallback(async (chave: ChaveApi, nome: string) => {
    if (!nome.trim()) {
      addToast({ type: "warning", title: "Nome inválido", description: "O nome não pode ficar vazio." });
      return false;
    }
    setOperacaoChave(chave.id);
    const resultado = await api.renomearChaveApi(chave.id, nome.trim());
    setOperacaoChave(null);
    if (!resultado.ok) {
      addToast({ type: "error", title: "Renomeação falhou", description: resultado.erro });
      return false;
    }
    setChaves((atual) => atual.map((item) => item.id === chave.id ? resultado.dados.chave : item));
    addToast({ type: "success", title: "API key renomeada", description: `Agora chamada “${nome.trim()}”.` });
    return true;
  }, [addToast]);

  const revogarChave = useCallback(async (chave: ChaveApi) => {
    setOperacaoChave(chave.id);
    const estadoAnterior = chaves;
    setChaves((atual) => atual.map((item) => item.id === chave.id ? { ...item, estado: "REVOGADA" as const, revogada_em: new Date().toISOString() } : item));
    const resultado = await api.revogarChaveApi(chave.id);
    setOperacaoChave(null);
    if (!resultado.ok) {
      setChaves(estadoAnterior);
      addToast({ type: "error", title: "Revogação não concluída", description: resultado.erro });
      return false;
    }
    addToast({ type: "success", title: "API key revogada", description: "O acesso deixa de funcionar na próxima requisição." });
    return true;
  }, [addToast, chaves]);

  const rotacionarChave = useCallback(async (chave: ChaveApi) => {
    setOperacaoChave(chave.id);
    const resultado = await api.rotacionarChaveApi(chave.id);
    setOperacaoChave(null);
    if (!resultado.ok) {
      addToast({ type: "error", title: "Rotação não concluída", description: resultado.erro });
      return false;
    }
    setChaves((atual) => [resultado.dados.chave, ...atual.map((item) => item.id === chave.id ? { ...item, estado: "REVOGADA" as const } : item)]);
    setSegredo(resultado.dados);
    return true;
  }, [addToast]);

  const criarPerfilRecomendado = useCallback(async () => {
    if (!statusMcp.enabled) {
      addToast({ type: "warning", title: "MCP desativado", description: "Ative a integração neste ambiente antes de preparar o perfil." });
      return null;
    }
    const preset = PRESETS_AGENTES.find((item) => item.id === "exploracao");
    if (!preset) {
      addToast({ type: "error", title: "Preset não encontrado", description: "O preset de exploração não está disponível." });
      return null;
    }

    let agente = agentes.find((item) => item.preset_id === "exploracao") ?? null;
    if (agente?.estado === "PUBLICADO") return agente;

    if (!agente) {
      const resultadoCriacao = await api.criarAgente(entradaDeDraft(draftDePreset(preset, perfil)));
      if (!resultadoCriacao.ok) {
        addToast({ type: "error", title: "Perfil não criado", description: resultadoCriacao.erro });
        return null;
      }
      const novoAgente = resultadoCriacao.dados.agente;
      agente = novoAgente;
      setAgentes((atual) => [...atual.filter((item) => item.id !== novoAgente.id), novoAgente]);
    }

    const resultado = agente.estado === "INATIVO"
      ? await api.alterarEstadoAgente(agente.id, "PUBLICADO")
      : await api.publicarAgente(agente.id);
    if (!resultado.ok) {
      addToast({ type: "error", title: "Perfil não publicado", description: resultado.erro });
      return null;
    }

    const agentePublicado = resultado.dados.agente;
    setAgentes((atual) => [...atual.filter((item) => item.id !== agentePublicado.id), agentePublicado]);
    addToast({ type: "success", title: "Perfil de exploração pronto", description: "O perfil publicado já pode ser usado na conexão." });
    return agentePublicado;
  }, [addToast, agentes, perfil, statusMcp.enabled]);

  const executarTeste = useCallback(async (dryRun: boolean, confirmarDestrutiva = false) => {
    if (!draft?.id || !toolTeste) {
      setErroTeste({ mensagem: "Salve o agente e selecione uma tool antes de testar." });
      return;
    }
    const argumentos = parseArgumentosJson(argumentosTeste);
    if (!argumentos.ok) {
      setErroTeste({ mensagem: argumentos.erro });
      return;
    }
    setTestando(dryRun ? "dry" : "real");
    setErroTeste(null);
    setResultadoTeste(null);
    const resultado = await api.testarAgente(draft.id, {
      tool: toolTeste,
      argumentos: argumentos.valor,
      dry_run: dryRun,
      confirmar_destrutiva: confirmarDestrutiva,
      chave_idempotencia: dryRun ? undefined : crypto.randomUUID(),
    });
    setTestando(null);
    if (!resultado.ok) {
      setErroTeste({ mensagem: resultado.erro, codigo: resultado.codigo, correlationId: resultado.correlationId });
      return;
    }
    setResultadoTeste(resultado.dados.teste);
    void carregarHistorico({ ...filtrosAuditoria, pagina: 1 });
  }, [argumentosTeste, carregarHistorico, draft?.id, filtrosAuditoria, toolTeste]);

  const aplicarFiltrosAuditoria = useCallback((dados: Partial<FiltrosAuditoria>) => {
    const novos = { ...filtrosAuditoria, ...dados, pagina: dados.pagina ?? 1 };
    setFiltrosAuditoria(novos);
    void carregarHistorico(novos);
  }, [carregarHistorico, filtrosAuditoria]);

  return {
    secao, setSecao, agentes, chaves, eventos, paginacao, carregando, erro, carregar,
    draft, agenteSelecionado, alterado, salvando, publicando, salvar, publicar, abrirAgente, abrirPreset,
    criarPersonalizado, atualizarDraft, alternarTool, alternarEstado,
    catalogo, filtros, setFiltros, limparFiltros: () => setFiltros(FILTROS_INICIAIS), tools, toolsDoAgente,
    operacaoChave, segredo, setSegredo, criarChave, renomearChave, revogarChave, rotacionarChave,
    toolTeste, setToolTeste, argumentosTeste, setArgumentosTeste, testando, resultadoTeste, erroTeste, executarTeste,
    filtrosAuditoria, aplicarFiltrosAuditoria, carregandoHistorico,
    statusMcp,
    criarPerfilRecomendado,
  };
}

export type UseAgentesModuleReturn = {
  secao: SecaoAgentes;
  setSecao: Dispatch<SetStateAction<SecaoAgentes>>;
  agentes: Agente[];
  chaves: ChaveApi[];
  eventos: EventoAuditoria[];
  paginacao: Paginacao;
  carregando: boolean;
  erro: string | null;
  carregar: () => Promise<void>;
  draft: DraftAgente | null;
  agenteSelecionado: Agente | null;
  alterado: boolean;
  salvando: boolean;
  publicando: boolean;
  salvar: () => Promise<Agente | null>;
  publicar: () => Promise<boolean>;
  abrirAgente: (agente: Agente) => void;
  abrirPreset: (preset: PresetAgente) => void;
  criarPersonalizado: () => void;
  atualizarDraft: (dados: Partial<DraftAgente>) => void;
  alternarTool: (nome: string, selecionada: boolean) => void;
  alternarEstado: (agente: Agente) => Promise<void>;
  catalogo: ItemCatalogo[];
  filtros: FiltrosCatalogo;
  limparFiltros: () => void;
  tools: DefinicaoToolMcp[];
  toolsDoAgente: DefinicaoToolMcp[];
  operacaoChave: string | null;
  segredo: ChaveApiCriada | null;
  setSegredo: Dispatch<SetStateAction<ChaveApiCriada | null>>;
  criarChave: (entrada: ChaveApiEntrada) => Promise<boolean>;
  renomearChave: (chave: ChaveApi, nome: string) => Promise<boolean>;
  revogarChave: (chave: ChaveApi) => Promise<boolean>;
  rotacionarChave: (chave: ChaveApi) => Promise<boolean>;
  toolTeste: string;
  setToolTeste: Dispatch<SetStateAction<string>>;
  argumentosTeste: string;
  setArgumentosTeste: Dispatch<SetStateAction<string>>;
  testando: "dry" | "real" | null;
  resultadoTeste: ResultadoTeste | null;
  erroTeste: { mensagem: string; codigo?: string; correlationId?: string } | null;
  executarTeste: (dryRun: boolean, confirmarDestrutiva?: boolean) => Promise<void>;
  filtrosAuditoria: FiltrosAuditoria;
  aplicarFiltrosAuditoria: (dados: Partial<FiltrosAuditoria>) => void;
  carregandoHistorico: boolean;
  statusMcp: StatusMcp;
  criarPerfilRecomendado: () => Promise<Agente | null>;
};
