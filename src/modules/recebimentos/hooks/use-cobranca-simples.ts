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
/** Eixo situação: cliente em atraso (alguma vencida aberta) x em dia. */
export type SituacaoFiltro = "todos" | "em_atraso" | "em_dia";
/** Eixo tempo: atrasado há muito tempo (>30d) x vencendo nos próximos 7 dias. */
export type TempoFiltro = "qualquer" | "atraso_longo" | "a_vencer_proximo";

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
  situacao: SituacaoFiltro;
  setSituacao: (situacao: SituacaoFiltro) => void;
  tempo: TempoFiltro;
  setTempo: (tempo: TempoFiltro) => void;
  busca: string;
  setBusca: (valor: string) => void;
  parcelasSelecionado: Parcela[];
  vencidasSelecionado: Parcela[];
  parcelasDeCliente: (idLead: string) => Parcela[];
  carregandoParcelas: boolean;
  pagandoId: string | null;
  notaSalvandoId: string | null;
  pagar: (parcela: Parcela, dataISO?: string) => void;
  salvarNota: (parcela: Parcela, observacao: string | null) => Promise<boolean>;
  desfazerPagamento: (idParcela: string) => Promise<void>;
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
  const [situacao, setSituacao] = useState<SituacaoFiltro>("todos");
  const [tempo, setTempo] = useState<TempoFiltro>("qualquer");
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
  const estadoRef = useRef({ clientes, selecionadoId, parcelasPorLead, contatadosHoje });
  estadoRef.current = { clientes, selecionadoId, parcelasPorLead, contatadosHoje };
  const recargaRef = useRef(0);

  useEffect(() => {
    setContatadosHoje(lerContatosIniciais());
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setBusca(buscaDigitada.trim()), DEBOUNCE_BUSCA_MS);
    return () => clearTimeout(timer);
  }, [buscaDigitada]);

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

  // Dois eixos combináveis (AND):
  // - situação usa quantidadeAtrasadas da carteira (servidor, recorte atual):
  //   em_atraso = >0 vencidas; em_dia = nenhuma.
  // - tempo usa as parcelas carregadas do lead: atraso_longo = alguma vencida
  //   há >30d; a_vencer_proximo = alguma parcela a vencer em até 7 dias.
  // Ex.: situacao=em_dia + recorte=P3 (“só a P3 de quem está em dia”) sai do
  // servidor (carteira já filtrada por numero_parcela) + quantidadeAtrasadas==0.
  const clientesVisiveis = useMemo(() => {
    const seteDiasMs = 7 * 86_400_000;
    const agora = Date.now();
    return clientes.filter((c) => {
      if (situacao === "em_atraso" && c.quantidadeAtrasadas === 0) return false;
      if (situacao === "em_dia" && c.quantidadeAtrasadas !== 0) return false;
      if (tempo === "atraso_longo") {
        const parcelas = parcelasPorLead[c.id_lead] ?? [];
        if (!parcelas.some((p) => p.status === "ATRASADA" && diasAtrasoDe(p) > 30)) return false;
      }
      if (tempo === "a_vencer_proximo") {
        const parcelas = parcelasPorLead[c.id_lead] ?? [];
        const proximo = parcelas.some(
          (p) =>
            p.status === "AGUARDANDO" &&
            new Date(p.data_vencimento).getTime() - agora >= 0 &&
            new Date(p.data_vencimento).getTime() - agora <= seteDiasMs,
        );
        if (!proximo) return false;
      }
      return true;
    });
  }, [situacao, tempo, clientes, parcelasPorLead]);

  // KPIs derivam da lista já filtrada pelo servidor por número_parcela e
  // recortada pelo chip: o contador do header e o "falta receber" acompanham
  // exatamente os clientes exibidos.
  const faltaReceber = useMemo(
    () => clientesVisiveis.reduce((soma, c) => soma + c.valorEmRisco, 0),
    [clientesVisiveis],
  );
  const quantidadeDevendo = clientesVisiveis.length;

  const semContatoHoje = useMemo(
    () => clientesVisiveis.filter((c) => !contatadosHoje.has(c.id_lead)).length,
    [clientesVisiveis, contatadosHoje],
  );

  const atualizarParcelasLead = useCallback((idLead: string, parcelaAtualizada: Parcela) => {
    setParcelasPorLead((atual) => ({
      ...atual,
      [idLead]: (atual[idLead] ?? []).map((p) => (p.id === parcelaAtualizada.id ? parcelaAtualizada : p)),
    }));
  }, []);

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

  // Desfazer unitário (sem pilha): reverte UMA parcela via
  // data_pagamento=null (o PATCH /api/parcelas/:id aceita, mesmo padrão do
  // use-lead-parcelas.ts do kanban), reaplica o estado local e recarrega.
  const desfazerPagamento = useCallback(
    async (idParcela: string) => {
      setPagandoId(idParcela);
      const resultado = await apiAtualizarParcela(idParcela, { data_pagamento: null });
      setPagandoId(null);
      if (!resultado.ok) {
        addToast({ type: "error", title: "Erro ao desfazer pagamento", description: resultado.erro });
        return;
      }
      const parcela = resultado.dados.parcela;
      // A resposta do PATCH vem com data_pagamento:null/status AGUARDANDO;
      // computarStatusParcelas marca ATRASADA quando vencida.
      const revertida = computarStatusParcelas([parcela])[0] ?? parcela;
      atualizarParcelasLead(parcela.id_lead, revertida);
      sincronizarCliente(parcela.id_lead, [
        ...(estadoRef.current.parcelasPorLead[parcela.id_lead] ?? []),
      ].map((p) => (p.id === parcela.id ? revertida : p)));
      void recarregar();
      addToast({
        type: "info",
        title: "Pagamento desfeito",
        description: "A parcela voltou para a cobrança.",
      });
    },
    [addToast, atualizarParcelasLead, recarregar, sincronizarCliente],
  );

  const pagar = useCallback(
    (parcela: Parcela, dataISO?: string) => {
      const idLead = parcela.id_lead;
      const dataEfetiva = dataISO ?? new Date().toISOString();
      const backup = estadoRef.current.parcelasPorLead[idLead] ?? [];
      const otimista = (atual: Record<string, Parcela[]>) => ({
        ...atual,
        [idLead]: (atual[idLead] ?? []).map((p) =>
          p.id === parcela.id ? { ...p, status: "PAGA" as const, data_pagamento: dataEfetiva } : p,
        ),
      });
      setPagandoId(parcela.id);
      setParcelasPorLead(otimista);
      sincronizarCliente(idLead, otimista(estadoRef.current.parcelasPorLead)[idLead] ?? []);

      const aplicar = async () => {
        const resultado = await apiPagarParcela(parcela.id, { data_pagamento: dataEfetiva });
        if (!resultado.ok) throw new Error(resultado.erro);
        atualizarParcelasLead(idLead, resultado.dados.parcela);
        sincronizarCliente(idLead, [
          ...(estadoRef.current.parcelasPorLead[idLead] ?? []),
        ].map((p) => (p.id === parcela.id ? resultado.dados.parcela : p)));
      };

      void aplicar()
        .then(() => {
          setPagandoId(null);
          addToast({
            type: "success",
            title: `Parcela P${parcela.numero_parcela} paga · ${formataMoeda(parcela.valor)}`,
            duration: 8000,
            action: { label: "Desfazer", run: () => void desfazerPagamento(parcela.id) },
          });
          void recarregar();
        })
        .catch((erroApi: Error) => {
          setPagandoId(null);
          setParcelasPorLead((atual) => ({ ...atual, [idLead]: backup }));
          sincronizarCliente(idLead, backup);
          addToast({ type: "error", title: "Erro ao registrar pagamento", description: erroApi.message });
        });
    },
    [addToast, atualizarParcelasLead, desfazerPagamento, recarregar, sincronizarCliente],
  );

  // Sem pilha: salvar reaplica a parcela e o toast de sucesso vem do
  // NotaCobranca; em erro, toast simples aqui. Para corrigir, basta re-salvar
  // o texto anterior diretamente.
  const salvarNota = useCallback(
    async (parcela: Parcela, observacao: string | null): Promise<boolean> => {
      const idLead = parcela.id_lead;
      const nova = observacao?.trim() ? observacao.trim() : null;
      setNotaSalvandoId(parcela.id);
      try {
        const resultado = await apiAtualizarParcela(parcela.id, { observacao_cobranca: nova });
        if (!resultado.ok) throw new Error(resultado.erro);
        atualizarParcelasLead(idLead, resultado.dados.parcela);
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
    [addToast, atualizarParcelasLead],
  );

  const contatadoHoje = useCallback(
    (idLead: string) => contatadosHoje.has(idLead),
    [contatadosHoje],
  );

  const registrarContato = useCallback((cliente: ClienteCarteira, _parcela: Parcela) => {
    void _parcela;
    setContatadosHoje((atual) => {
      if (atual.has(cliente.id_lead)) return atual;
      const proximo = new Set(atual);
      proximo.add(cliente.id_lead);
      salvarContatos(proximo);
      return proximo;
    });
  }, []);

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

  return {
    carregando,
    erro,
    clientes: clientesVisiveis,
    selecionado,
    selecionar: setSelecionadoId,
    faltaReceber,
    quantidadeDevendo: clientesVisiveis.length,
    semContatoHoje,
    recorte,
    setRecorte,
    atualizarParcelasLead,
    situacao,
    setSituacao,
    tempo,
    setTempo,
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
    desfazerPagamento,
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
