"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { listarRecebimentos } from "@/lib/api/recebimentos";
import { listarParcelasLead } from "@/lib/api/parcelas";
import { useToast } from "@/components/ui/toast";
import type {
  AbaCobranca,
  ClienteInadimplencia,
  FiltrosRecebimentos,
  ParcelaCobranca,
  RecebimentosResposta,
} from "@/lib/api/recebimentos";

const DEFAULT_PAGINA = 1;
const DEFAULT_POR_PAGINA = 50;
const MAX_POR_PAGINA = 100;
const DEBOUNCE_BUSCA_MS = 350;

// P2–P12: a primeira parcela (P1) fica fora da régua de cobrança.
const PRIMEIRA_PARCELA = 1;
const ULTIMA_PARCELA_REGUA = 12;

type UseCobrancaReturn = {
  carregando: boolean;
  erro: string | null;
  aba: AbaCobranca;
  setAba: (aba: AbaCobranca) => void;
  recarregar: () => void;
  limparFiltros: () => void;
  mesReferencia: string;
  setMesReferencia: (valor: string) => void;
  aging: "1_30" | "31_60" | "61_mais" | null;
  setAging: (valor: "1_30" | "31_60" | "61_mais" | null) => void;
  busca: string;
  setBusca: (valor: string) => void;
  pagina: number;
  porPagina: number;
  setPagina: (pagina: number) => void;
  totalItens: number;
  totalPaginas: number;
  idPdv: string;
  setIdPdv: (valor: string) => void;
  idFuncionario: string;
  setIdFuncionario: (valor: string) => void;
  dataInicial: string;
  setDataInicial: (valor: string) => void;
  dataFinal: string;
  setDataFinal: (valor: string) => void;
  itensAberto: ParcelaCobranca[];
  clientesInadimplencia: ClienteInadimplencia[];
  contadores: { a_vencer: number; em_atraso: number; inadimplencia: number };
  temDados: boolean;
  expandido: string | null; // id_lead
  setExpandido: (idLead: string | null) => void;
  copiarTelefone: (telefone: string) => void;
  opcoesPdvs: Array<{ id: string; nome: string }>;
  opcoesResponsaveis: Array<{ id: string; nome: string }>;
  // Parcelas P2–P12 do lead, carregadas lazy ao expandir um cliente.
  parcelasDoLead: Record<string, ParcelaCobranca[]>;
  carregarParcelasDoLead: (idLead: string) => Promise<void>;
};

export function useCobranca(): UseCobrancaReturn {
  const { addToast } = useToast();
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  // Filtros vivem na URL: fonte de verdade. Back/forward e F5 sobrevivem.
  const filtros = useMemo<FiltrosRecebimentos>(
    () => ({
      aba: (searchParams.get("aba") as AbaCobranca) ?? "a_vencer",
      mes_referencia: searchParams.get("mes_referencia") || undefined,
      aging:
        (searchParams.get("aging") as "1_30" | "31_60" | "61_mais" | null) ??
        undefined,
      busca: searchParams.get("busca") || undefined,
      pagina: Math.max(1, Number(searchParams.get("pagina")) || DEFAULT_PAGINA),
      por_pagina: Math.min(
        MAX_POR_PAGINA,
        Math.max(1, Number(searchParams.get("por_pagina")) || DEFAULT_POR_PAGINA),
      ),
      id_pdv: searchParams.get("id_pdv") || undefined,
      id_funcionario: searchParams.get("id_funcionario") || undefined,
      data_inicial: searchParams.get("data_inicial") || undefined,
      data_final: searchParams.get("data_final") || undefined,
    }),
    [searchParams],
  );

  const [dados, setDados] = useState<RecebimentosResposta | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [expandido, setExpandido] = useState<string | null>(null);
  const [telefoneCopiado, setTelefoneCopiado] = useState<{ telefone: string; hora: number } | null>(
    null,
  );
  const [parcelasDoLead, setParcelasDoLead] = useState<Record<string, ParcelaCobranca[]>>({});
  // Busca digitada localmente (reage imediato), sincronizada com URL após debounce.
  const [buscaDigitada, setBuscaDigitada] = useState(filtros.busca ?? "");
  // Request id: apenas a resposta da requisição mais recente vence.
  const requestIdRef = useRef(0);

  const mudarFiltros = useCallback(
    (patch: Partial<FiltrosRecebimentos>) => {
      const proximo = { ...filtros, ...patch };
      if (proximo.pagina === undefined) proximo.pagina = DEFAULT_PAGINA;
      const params = new URLSearchParams();
      if (proximo.aba) params.set("aba", proximo.aba);
      if (proximo.mes_referencia) params.set("mes_referencia", proximo.mes_referencia);
      if (proximo.aging) params.set("aging", proximo.aging);
      if (proximo.busca) params.set("busca", proximo.busca);
      if (proximo.pagina) params.set("pagina", String(proximo.pagina));
      if (proximo.por_pagina) params.set("por_pagina", String(proximo.por_pagina));
      if (proximo.id_pdv) params.set("id_pdv", proximo.id_pdv);
      if (proximo.id_funcionario) params.set("id_funcionario", proximo.id_funcionario);
      if (proximo.data_inicial) params.set("data_inicial", proximo.data_inicial);
      if (proximo.data_final) params.set("data_final", proximo.data_final);
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [filtros, pathname, router],
  );

  const carregar = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setCarregando(true);
    setErro(null);
    try {
      const resultado = await listarRecebimentos(filtros);
      // Apenas a requisição mais recente escreve no estado.
      if (requestId !== requestIdRef.current) return;
      if (resultado.ok) {
        setDados(resultado.dados);
      } else {
        setDados(null);
        setErro(resultado.erro ?? "Erro ao buscar cobrança.");
      }
    } catch {
      if (requestId !== requestIdRef.current) return;
      setDados(null);
      setErro("Erro ao buscar cobrança.");
    } finally {
      if (requestId === requestIdRef.current) {
        setCarregando(false);
      }
    }
  }, [filtros]);

  // Recarrega sempre que os filtros (URL) mudam, incluindo back/forward.
  useEffect(() => {
    void carregar();
  }, [carregar]);

  const buscaUrl = filtros.busca ?? "";

  useEffect(() => {
    setBuscaDigitada(buscaUrl);
  }, [buscaUrl]);

  // Debounce da busca: input reage imediato, URL/fetch esperam a pausa.
  useEffect(() => {
    if (buscaDigitada === buscaUrl) return;
    const timer = setTimeout(() => {
      mudarFiltros({ busca: buscaDigitada || undefined, pagina: DEFAULT_PAGINA });
    }, DEBOUNCE_BUSCA_MS);
    return () => clearTimeout(timer);
  }, [buscaDigitada, buscaUrl, mudarFiltros]);

  const limparFiltros = useCallback(() => {
    setBuscaDigitada("");
    mudarFiltros({
      mes_referencia: undefined,
      aging: undefined,
      busca: undefined,
      id_pdv: undefined,
      id_funcionario: undefined,
      data_inicial: undefined,
      data_final: undefined,
      pagina: DEFAULT_PAGINA,
    });
  }, [mudarFiltros]);

  const cobranca = dados?.cobranca;
  const contadores = useMemo(
    () => ({
      a_vencer: cobranca?.contadores.a_vencer ?? 0,
      em_atraso: cobranca?.contadores.em_atraso ?? 0,
      inadimplencia: cobranca?.contadores.inadimplencia ?? 0,
    }),
    [cobranca],
  );

  const paginacao = useMemo(
    () => ({
      pagina: cobranca?.paginacao.pagina ?? filtros.pagina ?? DEFAULT_PAGINA,
      por_pagina: cobranca?.paginacao.por_pagina ?? filtros.por_pagina ?? DEFAULT_POR_PAGINA,
      total: cobranca?.paginacao.total ?? 0,
      total_paginas: cobranca?.paginacao.total_paginas ?? 0,
    }),
    [cobranca, filtros.pagina, filtros.por_pagina],
  );

  const itensAberto: ParcelaCobranca[] = cobranca && (cobranca.aba === "a_vencer" || cobranca.aba === "em_atraso")
    ? cobranca.itens
    : [];

  const clientesInadimplencia: ClienteInadimplencia[] =
    cobranca && cobranca.aba === "inadimplencia" ? cobranca.itens : [];

  const temDados = useMemo(() => !carregando && !erro, [carregando, erro]);

  const copiarTelefone = useCallback(
    (telefone: string) => {
      navigator.clipboard
        .writeText(telefone)
        .then(() => {
          setTelefoneCopiado({ telefone, hora: Date.now() });
          addToast({
            type: "success",
            title: "Telefone copiado",
            description: telefone,
          });
        })
        .catch(() => {
          addToast({ type: "error", title: "Erro ao copiar telefone" });
        });
    },
    [addToast],
  );

  // Reutiliza a consulta existente de parcelas do lead para montar a régua P2–P12.
  // P1 fica fora da cobrança; canceladas/abortadas continuam aparecendo na régua.
  // Carrega lazy também para inadimplência: cliente.parcelas traz só vencidas.
  const carregarParcelasDoLead = useCallback(async (idLead: string) => {
    if (parcelasDoLead[idLead]) return;
    const resultado = await listarParcelasLead(idLead, { limit: 300 });
    if (!resultado.ok) {
      addToast({ type: "error", title: "Erro ao carregar parcelas do lead" });
      return;
    }
    const p2p12 = resultado.dados.parcelas
      .filter(
        (p) =>
          p.numero_parcela >= PRIMEIRA_PARCELA + 1 &&
          p.numero_parcela <= ULTIMA_PARCELA_REGUA,
      )
      .map((p): ParcelaCobranca => ({
        id_parcela: p.id,
        id_lead: p.id_lead,
        nome: "",
        telefone: "",
        numero_parcela: p.numero_parcela,
        quantidade_total: p.quantidade_total,
        mes_referencia: "",
        data_vencimento: p.data_vencimento,
        data_pagamento: p.data_pagamento,
        status: p.status,
        dias: 0,
        indicador: "a_vencer",
      }));
    setParcelasDoLead((atual) => ({ ...atual, [idLead]: p2p12 }));
  }, [addToast, parcelasDoLead]);

  useEffect(() => {
    const timer = setTimeout(() => setTelefoneCopiado(null), 1500);
    return () => clearTimeout(timer);
  }, [telefoneCopiado]);

  return {
    carregando,
    erro,
    aba: filtros.aba,
    setAba: (aba) => mudarFiltros({ aba, pagina: DEFAULT_PAGINA }),
    recarregar: carregar,
    limparFiltros,
    mesReferencia: filtros.mes_referencia ?? "",
    setMesReferencia: (valor) =>
      mudarFiltros({ mes_referencia: valor || undefined, pagina: DEFAULT_PAGINA }),
    aging: filtros.aging ?? null,
    setAging: (valor) => mudarFiltros({ aging: valor, pagina: DEFAULT_PAGINA }),
    busca: buscaDigitada,
    setBusca: setBuscaDigitada,
    pagina: paginacao.pagina,
    porPagina: paginacao.por_pagina,
    setPagina: (pagina) => mudarFiltros({ pagina }),
    totalItens: paginacao.total,
    totalPaginas: paginacao.total_paginas,
    idPdv: filtros.id_pdv ?? "",
    setIdPdv: (valor) => mudarFiltros({ id_pdv: valor, pagina: DEFAULT_PAGINA }),
    idFuncionario: filtros.id_funcionario ?? "",
    setIdFuncionario: (valor) =>
      mudarFiltros({ id_funcionario: valor, pagina: DEFAULT_PAGINA }),
    dataInicial: filtros.data_inicial ?? "",
    setDataInicial: (valor) => mudarFiltros({ data_inicial: valor, pagina: DEFAULT_PAGINA }),
    dataFinal: filtros.data_final ?? "",
    setDataFinal: (valor) => mudarFiltros({ data_final: valor, pagina: DEFAULT_PAGINA }),
    itensAberto,
    clientesInadimplencia,
    contadores,
    temDados,
    expandido,
    setExpandido,
    copiarTelefone,
    opcoesPdvs: dados?.opcoes?.pdvs ?? [],
    opcoesResponsaveis: dados?.opcoes?.responsaveis ?? [],
    parcelasDoLead,
    carregarParcelasDoLead,
  };
}
