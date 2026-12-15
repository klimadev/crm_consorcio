"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listarRecebimentos, type ClienteCarteira } from "@/lib/api/recebimentos";
import {
  atualizarParcela as apiAtualizarParcela,
  listarParcelasLead,
  pagarParcela as apiPagarParcela,
  type Parcela,
} from "@/lib/api/parcelas";
import { computarStatusParcelas } from "@/lib/financeiro/parcelas";
import { useToast } from "@/components/ui/toast";
import { formataMoeda } from "@/lib/utils";
import { normalizarTelefoneParaWhatsapp } from "@/lib/phone";

const TODAS_AS_PARCELAS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const DEBOUNCE_BUSCA_MS = 350;
const CHAVE_CONTATO = "recebimentos-contato-hoje";

export type RecorteParcelas = "todas" | number;
export type ChipFiltro = "todos" | "atraso_longo" | "em_dia_proximo";

export function diasAtrasoDe(parcela: Parcela): number {
  return Math.max(0, Math.floor((Date.now() - new Date(parcela.data_vencimento).getTime()) / 86_400_000));
}

export type UseCobrancaSimplesReturn = {
  carregando: boolean;
  erro: string | null;
  clientes: ClienteCarteira[];
  selecionado: ClienteCarteira | null;
  selecionar: (idLead: string) => void;
  faltaReceber: number;
  quantidadeDevendo: number;
  semContatoHoje: number;
  recorte: RecorteParcelas;
  setRecorte: (recorte: RecorteParcelas) => void;
  atualizarParcelasLead: (idLead: string, parcelaAtualizada: Parcela) => void;
  chip: ChipFiltro;
  setChip: (chip: ChipFiltro) => void;
  busca: string;
  setBusca: (valor: string) => void;
  parcelasSelecionado: Parcela[];
  vencidasSelecionado: Parcela[];
  parcelasDeCliente: (idLead: string) => Parcela[];
  carregandoParcelas: boolean;
  pagandoId: string | null;
  notaSalvandoId: string | null;
  pagar: (parcela: Parcela) => void;
  salvarNota: (parcela: Parcela, observacao: string | null) => Promise<boolean>;
  desfazer: () => void;
  refazer: () => void;
  podeDesfazer: boolean;
  podeRefazer: boolean;
  contatadoHoje: (idLead: string) => boolean;
  registrarContato: (cliente: ClienteCarteira, parcela: Parcela) => void;
  copiarTelefone: (cliente: ClienteCarteira) => void;
  waLinkDe: (cliente: ClienteCarteira, parcela?: Parcela) => string;
  focoAberto: boolean;
  filaFoco: ClienteCarteira[];
  indiceFoco: number;
  abrirFoco: () => void;
  fecharFoco: () => void;
  irParaFoco: (indice: number) => void;
  avancarFoco: () => void;
};

type Snapshot = {
  clientes: ClienteCarteira[];
  selecionadoId: string | null;
  parcelasPorLead: Record<string, Parcela[]>;
  contatadosHoje: Set<string>;
};

type AcaoHistorico = {
  rotulo: string;
  antes: Snapshot;
  depois: Snapshot;
  desfazerApi?: () => Promise<void>;
  refazerApi?: () => Promise<void>;
};

function lerContatosIniciais(): Set<string> {
  try {
    const bruto = window.localStorage.getItem(CHAVE_CONTATO);
    if (!bruto) return new Set();
    const { data, ids } = JSON.parse(bruto) as { data?: string; ids?: string[] };
    const hoje = new Date().toISOString().slice(0, 10);
    return data === hoje && Array.isArray(ids) ? new Set(ids) : new Set();
  } catch {
    return new Set();
  }
}

function salvarContatos(ids: Set<string>) {
  try {
    window.localStorage.setItem(
      CHAVE_CONTATO,
      JSON.stringify({ data: new Date().toISOString().slice(0, 10), ids: [...ids] }),
    );
  } catch {
    // storage indisponível: o contato vale só nesta sessão.
  }
}

export function useCobrancaSimples(): UseCobrancaSimplesReturn {
  const { addToast } = useToast();
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [clientes, setClientes] = useState<ClienteCarteira[]>([]);
  const [selecionadoId, setSelecionadoId] = useState<string | null>(null);
  const [recorte, setRecorte] = useState<RecorteParcelas>("todas");
  const [chip, setChip] = useState<ChipFiltro>("todos");
  const [buscaDigitada, setBuscaDigitada] = useState("");
  const [busca, setBusca] = useState("");
  const [parcelasPorLead, setParcelasPorLead] = useState<Record<string, Parcela[]>>({});
  const [carregandoParcelas, setCarregandoParcelas] = useState(false);
  const [pagandoId, setPagandoId] = useState<string | null>(null);
  const [notaSalvandoId, setNotaSalvandoId] = useState<string | null>(null);
  const [contatadosHoje, setContatadosHoje] = useState<Set<string>>(() => new Set());
  const [filaFoco, setFilaFoco] = useState<ClienteCarteira[]>([]);
  const [indiceFoco, setIndiceFoco] = useState(0);
  const [focoAberto, setFocoAberto] = useState(false);
  const historicoRef = useRef<{ pilha: AcaoHistorico[]; futuro: AcaoHistorico[] }>({ pilha: [], futuro: [] });
  const [versaoHistorico, setVersaoHistorico] = useState(0);
  const estadoRef = useRef({ clientes, selecionadoId, parcelasPorLead, contatadosHoje });
  estadoRef.current = { clientes, selecionadoId, parcelasPorLead, contatadosHoje };
  const bumpHistorico = useCallback(() => setVersaoHistorico((v) => v + 1), []);
  const recargaRef = useRef(0);

  useEffect(() => {
    setContatadosHoje(lerContatosIniciais());
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setBusca(buscaDigitada.trim()), DEBOUNCE_BUSCA_MS);
    return () => clearTimeout(timer);
  }, [buscaDigitada]);

  const snapshot = useCallback((): Snapshot => ({
    clientes: estadoRef.current.clientes,
    selecionadoId: estadoRef.current.selecionadoId,
    parcelasPorLead: estadoRef.current.parcelasPorLead,
    contatadosHoje: estadoRef.current.contatadosHoje,
  }), []);

  const restaurar = useCallback((snap: Snapshot) => {
    setClientes(snap.clientes);
    setSelecionadoId(snap.selecionadoId);
    setParcelasPorLead(snap.parcelasPorLead);
    setContatadosHoje(snap.contatadosHoje);
    salvarContatos(snap.contatadosHoje);
  }, []);

  const recarregar = useCallback(async () => {
    const idRecarga = ++recargaRef.current;
    setCarregando(true);
    setErro(null);
    const resultado = await listarRecebimentos({
      busca: busca || undefined,
      numero_parcela: recorte === "todas" ? undefined : recorte,
      por_pagina: 100,
    });
    if (recargaRef.current !== idRecarga) return;
    if (!resultado.ok) {
      setErro(resultado.erro);
      setCarregando(false);
      return;
    }
    const devendo = resultado.dados.carteira
      .filter((c) => c.estado === "em_atraso")
      .sort((a, b) => b.valorEmRisco - a.valorEmRisco);
    const emDia = resultado.dados.carteira
      .filter((c) => c.estado === "em_dia")
      .sort((a, b) => a.proximoVencimento?.localeCompare(b.proximoVencimento ?? "") ?? 0);
    setClientes([...devendo, ...emDia]);
    setSelecionadoId((atual) =>
      atual && [...devendo, ...emDia].some((c) => c.id_lead === atual)
        ? atual
        : devendo[0]?.id_lead ?? emDia[0]?.id_lead ?? null,
    );
    setCarregando(false);
  }, [busca, recorte]);

  useEffect(() => {
    void recarregar();
  }, [recarregar]);

  const selecionado = useMemo(
    () => clientes.find((c) => c.id_lead === selecionadoId) ?? null,
    [clientes, selecionadoId],
  );

  const faltaReceber = useMemo(
    () => clientes.reduce((soma, c) => soma + c.valorEmRisco, 0),
    [clientes],
  );

  const carregarParcelas = useCallback(
    async (idLead: string, forcar = false) => {
      if (!forcar && estadoRef.current.parcelasPorLead[idLead]) return;
      setCarregandoParcelas(true);
      const resultado = await listarParcelasLead(idLead, { limit: 300 });
      if (resultado.ok) {
        setParcelasPorLead((atual) => ({
          ...atual,
          [idLead]: computarStatusParcelas(resultado.dados.parcelas).filter(
            (p) => p.numero_parcela >= 2,
          ),
        }));
      } else {
        setErro(resultado.erro);
      }
      setCarregandoParcelas(false);
    },
    [],
  );

  const clienteFoco = filaFoco[indiceFoco] as ClienteCarteira | undefined;
  const idFoco = clienteFoco?.id_lead;

  useEffect(() => {
    if (focoAberto && idFoco) void carregarParcelas(idFoco);
  }, [focoAberto, idFoco, carregarParcelas]);

  useEffect(() => {
    if (selecionadoId && !focoAberto) void carregarParcelas(selecionadoId);
  }, [selecionadoId, focoAberto, carregarParcelas]);

  useEffect(() => {
    if (!focoAberto) return;
    const anterior = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const aoTeclar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") setFocoAberto(false);
    };
    document.addEventListener("keydown", aoTeclar);
    return () => {
      document.body.style.overflow = anterior;
      document.removeEventListener("keydown", aoTeclar);
    };
  }, [focoAberto]);

  const parcelasSelecionado = useMemo(
    () => (selecionadoId ? parcelasPorLead[selecionadoId] ?? [] : []),
    [parcelasPorLead, selecionadoId],
  );

  const parcelasDeCliente = useCallback(
    (idLead: string) => parcelasPorLead[idLead] ?? [],
    [parcelasPorLead],
  );

  const vencidasSelecionado = useMemo(
    () =>
      parcelasSelecionado.filter(
        (p) => p.status === "ATRASADA" && (recorte === "todas" || p.numero_parcela === recorte),
      ),
    [parcelasSelecionado, recorte],
  );

  const clientesVisiveis = useMemo(() => {
    if (chip === "atraso_longo") {
      return clientes.filter((c) =>
        (parcelasPorLead[c.id_lead] ?? []).some(
          (p) => p.status === "ATRASADA" && diasAtrasoDe(p) > 30,
        ),
      );
    }
    if (chip === "em_dia_proximo") {
      return clientes.filter((c) => c.quantidadeAtrasadas === 0);
    }
    return clientes;
  }, [chip, clientes, parcelasPorLead]);

  const semContatoHoje = useMemo(
    () => clientes.filter((c) => !contatadosHoje.has(c.id_lead)).length,
    [clientes, contatadosHoje],
  );

  const atualizarParcelasLead = useCallback((idLead: string, parcelaAtualizada: Parcela) => {
    setParcelasPorLead((atual) => ({
      ...atual,
      [idLead]: (atual[idLead] ?? []).map((p) => (p.id === parcelaAtualizada.id ? parcelaAtualizada : p)),
    }));
  }, []);

  const desfazerInterno = useCallback(async () => {
    const acao = historicoRef.current.pilha.pop();
    if (!acao) return;
    historicoRef.current.futuro.push(acao);
    bumpHistorico();
    if (acao.desfazerApi) await acao.desfazerApi().catch(() => undefined);
    restaurar(acao.antes);
    addToast({
      type: "info",
      title: `Desfeito: ${acao.rotulo}`,
      duration: 6500,
      action: { label: "Refazer", run: () => void refazerInterno() },
    });
  }, [addToast, bumpHistorico, restaurar]);

  const refazerInterno = useCallback(async () => {
    const acao = historicoRef.current.futuro.pop();
    if (!acao) return;
    historicoRef.current.pilha.push(acao);
    bumpHistorico();
    if (acao.refazerApi) await acao.refazerApi().catch(() => undefined);
    restaurar(acao.depois);
    addToast({
      type: "info",
      title: `Refeito: ${acao.rotulo}`,
      duration: 6500,
      action: { label: "Desfazer", run: () => void desfazerInterno() },
    });
  }, [addToast, bumpHistorico, restaurar]);

  useEffect(() => {
    const aoTeclar = (evento: KeyboardEvent) => {
      const alvo = evento.target as HTMLElement | null;
      if (alvo && /INPUT|TEXTAREA|SELECT/.test(alvo.tagName)) return;
      if (!(evento.ctrlKey || evento.metaKey) || evento.key.toLowerCase() !== "z") return;
      evento.preventDefault();
      if (evento.shiftKey) void refazerInterno();
      else void desfazerInterno();
    };
    document.addEventListener("keydown", aoTeclar);
    return () => document.removeEventListener("keydown", aoTeclar);
  }, [desfazerInterno, refazerInterno]);

  const registrar = useCallback(
    (acao: AcaoHistorico) => {
      historicoRef.current.pilha.push(acao);
      historicoRef.current.futuro = [];
      bumpHistorico();
      addToast({
        type: "success",
        title: acao.rotulo,
        duration: 6500,
        action: { label: "Desfazer", run: () => void desfazerInterno() },
      });
    },
    [addToast, bumpHistorico, desfazerInterno],
  );

  const sincronizarCliente = useCallback((idLead: string, parcelas: Parcela[]) => {
    setClientes((atual) =>
      atual.map((cliente) => {
        if (cliente.id_lead !== idLead) return cliente;
        const atrasadas = parcelas.filter((p) => p.status === "ATRASADA");
        const proxima = parcelas
          .filter((p) => p.status === "AGUARDANDO")
          .sort((a, b) => a.data_vencimento.localeCompare(b.data_vencimento))[0];
        return {
          ...cliente,
          estado: atrasadas.length ? "em_atraso" : "em_dia",
          valorEmRisco: atrasadas.reduce((soma, p) => soma + p.valor, 0),
          quantidadeAtrasadas: atrasadas.length,
          primeiroAtraso:
            [...atrasadas].sort((a, b) => a.data_vencimento.localeCompare(b.data_vencimento))[0]
              ?.data_vencimento ?? null,
          proximoVencimento: proxima?.data_vencimento ?? null,
        };
      }),
    );
  }, []);

  const pagar = useCallback(
    (parcela: Parcela) => {
      const antes = snapshot();
      const idLead = parcela.id_lead;
      const dataEfetiva = new Date().toISOString();
      const otimista = (atual: Record<string, Parcela[]>) => ({
        ...atual,
        [idLead]: (atual[idLead] ?? []).map((p) =>
          p.id === parcela.id ? { ...p, status: "PAGA" as const, data_pagamento: dataEfetiva } : p,
        ),
      });
      setPagandoId(parcela.id);
      setParcelasPorLead(otimista);
      sincronizarCliente(idLead, otimista(estadoRef.current.parcelasPorLead)[idLead] ?? []);

      const aplicar = async (payload: { data_pagamento: string | null }) => {
        const resultado = payload.data_pagamento
          ? await apiPagarParcela(parcela.id, { data_pagamento: payload.data_pagamento })
          : await apiAtualizarParcela(parcela.id, { data_pagamento: null });
        if (!resultado.ok) throw new Error(resultado.erro);
        atualizarParcelasLead(idLead, resultado.dados.parcela);
        sincronizarCliente(idLead, [
          ...(estadoRef.current.parcelasPorLead[idLead] ?? []),
        ].map((p) => (p.id === parcela.id ? resultado.dados.parcela : p)));
      };

      void aplicar({ data_pagamento: dataEfetiva })
        .then(() => {
          setPagandoId(null);
          const depois = snapshot();
          registrar({
            rotulo: `Parcela P${parcela.numero_parcela} paga · ${formataMoeda(parcela.valor)}`,
            antes,
            depois,
            desfazerApi: () => aplicar({ data_pagamento: null }),
            refazerApi: () => aplicar({ data_pagamento: dataEfetiva }),
          });
          void recarregar();
        })
        .catch((erroApi: Error) => {
          setPagandoId(null);
          restaurar(antes);
          addToast({ type: "error", title: "Erro ao registrar pagamento", description: erroApi.message });
        });
    },
    [addToast, atualizarParcelasLead, recarregar, registrar, restaurar, sincronizarCliente, snapshot],
  );

  const salvarNota = useCallback(
    async (parcela: Parcela, observacao: string | null): Promise<boolean> => {
      const antes = snapshot();
      const idLead = parcela.id_lead;
      const anterior = parcela.observacao_cobranca ?? null;
      const nova = observacao?.trim() ? observacao.trim() : null;
      setNotaSalvandoId(parcela.id);

      const aplicar = async (valor: string | null) => {
        const resultado = await apiAtualizarParcela(parcela.id, { observacao_cobranca: valor });
        if (!resultado.ok) throw new Error(resultado.erro);
        atualizarParcelasLead(idLead, resultado.dados.parcela);
      };

      try {
        await aplicar(nova);
        const depois: Snapshot = {
          ...antes,
          parcelasPorLead: {
            ...antes.parcelasPorLead,
            [idLead]: (antes.parcelasPorLead[idLead] ?? []).map((p) =>
              p.id === parcela.id ? { ...p, observacao_cobranca: nova } : p,
            ),
          },
        };
        registrar({
          rotulo: nova ? "Anotação salva" : "Anotação removida",
          antes,
          depois,
          desfazerApi: () => aplicar(anterior),
          refazerApi: () => aplicar(nova),
        });
        return true;
      } catch (erroApi) {
        addToast({
          type: "error",
          title: "Erro ao salvar anotação",
          description: erroApi instanceof Error ? erroApi.message : undefined,
        });
        return false;
      } finally {
        setNotaSalvandoId(null);
      }
    },
    [addToast, atualizarParcelasLead, registrar, snapshot],
  );

  const contatadoHoje = useCallback(
    (idLead: string) => contatadosHoje.has(idLead),
    [contatadosHoje],
  );

  const registrarContato = useCallback(
    (cliente: ClienteCarteira, parcela: Parcela) => {
      const antes = snapshot();
      setContatadosHoje((atual) => {
        const proximo = new Set(atual);
        proximo.add(cliente.id_lead);
        salvarContatos(proximo);
        return proximo;
      });
      const depois: Snapshot = {
        ...antes,
        contatadosHoje: new Set(antes.contatadosHoje).add(cliente.id_lead),
      };
      registrar({
        rotulo: `Cobrança aberta para ${cliente.nome.split(" ")[0]}`,
        antes,
        depois,
      });
      void parcela;
    },
    [registrar, snapshot],
  );

  const copiarTelefone = useCallback(
    (cliente: ClienteCarteira) => {
      void navigator.clipboard
        .writeText(cliente.telefone)
        .then(() =>
          addToast({ type: "success", title: "Telefone copiado", description: cliente.telefone }),
        )
        .catch(() =>
          addToast({ type: "error", title: "Não foi possível copiar o telefone" }),
        );
    },
    [addToast],
  );

  const waLinkDe = useCallback(
    (cliente: ClienteCarteira, parcela?: Parcela) => {
      const normalizado = normalizarTelefoneParaWhatsapp(cliente.telefone);
      if (!normalizado.waNumber) return "#";
      const atrasadas = parcela
        ? [parcela]
        : (estadoRef.current.parcelasPorLead[cliente.id_lead] ?? []).filter(
            (p) => p.status === "ATRASADA" && (recorte === "todas" || p.numero_parcela === recorte),
          );
      const total = atrasadas.reduce((soma, p) => soma + p.valor, 0);
      const texto = `Olá, ${cliente.nome.split(" ")[0]}! Aqui é da administradora do seu consórcio. Você tem ${atrasadas.length} parcela(s) vencida(s) totalizando ${formataMoeda(total)}. Podemos resolver?`;
      return `https://wa.me/${normalizado.waNumber}?text=${encodeURIComponent(texto)}`;
    },
    [recorte],
  );

  const abrirFoco = useCallback(() => {
    setFilaFoco(clientes.filter((c) => c.estado === "em_atraso"));
    const indiceAtual = clientes.findIndex((c) => c.id_lead === selecionadoId);
    setIndiceFoco(indiceAtual >= 0 ? indiceAtual : 0);
    setFocoAberto(true);
  }, [clientes, selecionadoId]);

  const fecharFoco = useCallback(() => setFocoAberto(false), []);

  const irParaFoco = useCallback((indice: number) => {
    setIndiceFoco((atual) => Math.min(Math.max(0, indice), Math.max(0, filaFoco.length - 1)) || atual);
  }, [filaFoco.length]);

  const avancarFoco = useCallback(() => {
    setIndiceFoco((atual) => Math.min(atual + 1, Math.max(0, filaFoco.length - 1)));
  }, [filaFoco.length]);

  void versaoHistorico;
  void recargaRef;

  return {
    carregando,
    erro,
    clientes: clientesVisiveis,
    selecionado,
    selecionar: setSelecionadoId,
    faltaReceber,
    quantidadeDevendo: clientes.length,
    semContatoHoje,
    recorte,
    setRecorte,
    atualizarParcelasLead,
    chip,
    setChip,
    busca: buscaDigitada,
    setBusca: setBuscaDigitada,
    parcelasSelecionado,
    vencidasSelecionado,
    parcelasDeCliente,
    carregandoParcelas,
    pagandoId,
    notaSalvandoId,
    pagar,
    salvarNota,
    desfazer: desfazerInterno,
    refazer: refazerInterno,
    podeDesfazer: historicoRef.current.pilha.length > 0,
    podeRefazer: historicoRef.current.futuro.length > 0,
    contatadoHoje,
    registrarContato,
    copiarTelefone,
    waLinkDe,
    focoAberto,
    filaFoco,
    indiceFoco,
    abrirFoco,
    fecharFoco,
    irParaFoco,
    avancarFoco,
  };
}

export { TODAS_AS_PARCELAS };
