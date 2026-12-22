"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import { listarParcelasLead, pagarParcela as apiPagarParcela } from "@/lib/api/parcelas";
import {
  listarRecebimentos,
  type ClienteInadimplencia,
  type FiltrosRecebimentos,
  type ParcelaCobranca,
  type RecebimentosResposta,
} from "@/lib/api/recebimentos";
import type { UseRecebimentos2Return } from "../types";

const PAGINA_INICIAL = 1;
const POR_PAGINA = 50;
const DEBOUNCE_BUSCA_MS = 350;

export function useRecebimentos2(): UseRecebimentos2Return {
  const { addToast } = useToast();
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const filtros = useMemo<FiltrosRecebimentos>(() => {
    const abaParam = searchParams.get("aba");
    const situacaoParam = searchParams.get("situacao");
    const agingParam = searchParams.get("aging");
    const numeroParcelaParam = Number(searchParams.get("numero_parcela"));
    const diaVencimentoParam = Number(searchParams.get("dia_vencimento"));
    return {
      aba: abaParam === "em_atraso" || abaParam === "inadimplencia" ? abaParam : "a_vencer",
      situacao: situacaoParam === "em_dia" || situacaoParam === "em_atraso" ? situacaoParam : undefined,
      mes_referencia: searchParams.get("mes_referencia") || undefined,
      aging: agingParam === "1_30" || agingParam === "31_60" || agingParam === "61_mais"
        ? agingParam
        : undefined,
      numero_parcela: numeroParcelaParam >= 2 && numeroParcelaParam <= 12 ? numeroParcelaParam : undefined,
      dia_vencimento: diaVencimentoParam === 15 || diaVencimentoParam === 20 ? diaVencimentoParam : undefined,
      busca: searchParams.get("busca") || undefined,
      pagina: Math.max(1, Number(searchParams.get("pagina")) || PAGINA_INICIAL),
      por_pagina: POR_PAGINA,
      id_pdv: searchParams.get("id_pdv") || undefined,
      id_funcionario: searchParams.get("id_funcionario") || undefined,
      data_inicial: searchParams.get("data_inicial") || undefined,
      data_final: searchParams.get("data_final") || undefined,
    };
  }, [searchParams]);

  const [dados, setDados] = useState<RecebimentosResposta | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [buscaDigitada, setBuscaDigitada] = useState(filtros.busca ?? "");
  const [expandido, setExpandido] = useState<string | null>(null);
  const [parcelasDoLead, setParcelasDoLead] = useState<Record<string, ParcelaCobranca[]>>({});
  const [planosCarregando, setPlanosCarregando] = useState<string[]>([]);
  const [pagandoId, setPagandoId] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const mudarFiltros = useCallback((patch: Partial<FiltrosRecebimentos>) => {
    const proximo = { ...filtros, ...patch };
    const params = new URLSearchParams();
    params.set("aba", proximo.aba ?? "a_vencer");
    if (proximo.situacao) params.set("situacao", proximo.situacao);
    if (proximo.mes_referencia) params.set("mes_referencia", proximo.mes_referencia);
    if (proximo.aging) params.set("aging", proximo.aging);
    if (proximo.numero_parcela) params.set("numero_parcela", String(proximo.numero_parcela));
    if (proximo.dia_vencimento) params.set("dia_vencimento", String(proximo.dia_vencimento));
    if (proximo.busca) params.set("busca", proximo.busca);
    params.set("pagina", String(proximo.pagina ?? PAGINA_INICIAL));
    params.set("por_pagina", String(POR_PAGINA));
    if (proximo.id_pdv) params.set("id_pdv", proximo.id_pdv);
    if (proximo.id_funcionario) params.set("id_funcionario", proximo.id_funcionario);
    if (proximo.data_inicial) params.set("data_inicial", proximo.data_inicial);
    if (proximo.data_final) params.set("data_final", proximo.data_final);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }, [filtros, pathname, router]);

  const carregar = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    setCarregando(true);
    setErro(null);
    try {
      const resultado = await listarRecebimentos(filtros);
      if (requestId !== requestIdRef.current) return;
      if (resultado.ok) {
        setDados(resultado.dados);
      } else {
        setDados(null);
        setErro(resultado.erro);
      }
    } catch {
      if (requestId !== requestIdRef.current) return;
      setDados(null);
      setErro("Não foi possível conectar ao serviço de recebimentos.");
    } finally {
      if (requestId === requestIdRef.current) setCarregando(false);
    }
  }, [filtros]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  useEffect(() => {
    setBuscaDigitada(filtros.busca ?? "");
  }, [filtros.busca]);

  useEffect(() => {
    if (buscaDigitada === (filtros.busca ?? "")) return;
    const timer = setTimeout(() => {
      mudarFiltros({ busca: buscaDigitada || undefined, pagina: PAGINA_INICIAL });
    }, DEBOUNCE_BUSCA_MS);
    return () => clearTimeout(timer);
  }, [buscaDigitada, filtros.busca, mudarFiltros]);

  useEffect(() => {
    setExpandido(null);
  }, [filtros.aba, filtros.pagina]);

  const limparFiltros = useCallback(() => {
    setBuscaDigitada("");
    mudarFiltros({
      mes_referencia: undefined,
      situacao: undefined,
      aging: undefined,
      numero_parcela: undefined,
      dia_vencimento: undefined,
      busca: undefined,
      id_pdv: undefined,
      id_funcionario: undefined,
      data_inicial: undefined,
      data_final: undefined,
      pagina: PAGINA_INICIAL,
    });
  }, [mudarFiltros]);

  // Pagamento direto da fila (vencida ou a vencer): data de hoje, depois
  // recarrega a fila — a parcela sai da lista/contadores.
  const pagarParcela = useCallback(
    async (idParcela: string, dataPagamento?: string): Promise<boolean> => {
      setPagandoId(idParcela);
      try {
        const dataEfetiva = dataPagamento ?? new Date().toISOString().slice(0, 10);
        const resultado = await apiPagarParcela(idParcela, { data_pagamento: dataEfetiva });
        if (!resultado.ok) {
          addToast({ type: "error", title: "Erro ao registrar pagamento", description: resultado.erro });
          return false;
        }
        addToast({ type: "success", title: "Parcela marcada como paga", duration: 2000 });
        void carregar();
        return true;
      } catch {
        addToast({ type: "error", title: "Erro ao registrar pagamento" });
        return false;
      } finally {
        setPagandoId(null);
      }
    },
    [addToast, carregar],
  );

  const copiarTelefone = useCallback((telefone: string) => {
    navigator.clipboard.writeText(telefone).then(() => {
      addToast({ type: "success", title: "Telefone copiado", description: telefone });
    }).catch(() => {
      addToast({ type: "error", title: "Não foi possível copiar o telefone" });
    });
  }, [addToast]);

  const alternarPlano = useCallback(async (idLead: string) => {
    if (expandido === idLead) {
      setExpandido(null);
      return;
    }

    setExpandido(idLead);
    if (parcelasDoLead[idLead] || planosCarregando.includes(idLead)) return;

    setPlanosCarregando((atual) => [...atual, idLead]);
    try {
      const resultado = await listarParcelasLead(idLead, { limit: 300 });
      if (!resultado.ok) {
        addToast({ type: "error", title: "Erro ao carregar a régua P2–P12", description: resultado.erro });
        return;
      }

      const parcelas = resultado.dados.parcelas.filter(
        (parcela) => parcela.numero_parcela >= 2 && parcela.numero_parcela <= 12,
      );
      const duasVencidas = parcelas.filter((parcela) => parcela.status === "ATRASADA").length >= 2;
      const mapeadas: ParcelaCobranca[] = parcelas.map((parcela) => ({
        id_parcela: parcela.id,
        id_lead: parcela.id_lead,
        nome: "",
        telefone: "",
        numero_parcela: parcela.numero_parcela,
        quantidade_total: parcela.quantidade_total,
        mes_referencia: parcela.data_vencimento.slice(0, 7),
        data_vencimento: parcela.data_vencimento,
        data_pagamento: parcela.data_pagamento,
        status: parcela.status,
        dias: 0,
        indicador: duasVencidas
          ? "duas_em_aberto"
          : parcela.status === "ATRASADA"
            ? "em_atraso"
            : "a_vencer",
      }));
      setParcelasDoLead((atual) => ({ ...atual, [idLead]: mapeadas }));
    } catch {
      addToast({ type: "error", title: "Erro ao carregar a régua P2–P12" });
    } finally {
      setPlanosCarregando((atual) => atual.filter((id) => id !== idLead));
    }
  }, [addToast, expandido, parcelasDoLead, planosCarregando]);

  const cobranca = dados?.cobranca;
  const itensAberto: ParcelaCobranca[] = cobranca && cobranca.aba !== "inadimplencia"
    ? cobranca.itens
    : [];
  const clientesInadimplencia: ClienteInadimplencia[] = cobranca?.aba === "inadimplencia"
    ? cobranca.itens
    : [];
  const paginacao = cobranca?.paginacao;

  return {
    carregando,
    erro,
    aba: filtros.aba ?? "a_vencer",
    setAba: (aba) => mudarFiltros({ aba, pagina: PAGINA_INICIAL }),
    recarregar: carregar,
    contadores: cobranca?.contadores ?? { a_vencer: 0, em_atraso: 0, inadimplencia: 0 },
    busca: buscaDigitada,
    setBusca: setBuscaDigitada,
    mesReferencia: filtros.mes_referencia ?? "",
    setMesReferencia: (valor) => mudarFiltros({ mes_referencia: valor || undefined, pagina: PAGINA_INICIAL }),
    idPdv: filtros.id_pdv ?? "",
    setIdPdv: (valor) => mudarFiltros({ id_pdv: valor || undefined, pagina: PAGINA_INICIAL }),
    idFuncionario: filtros.id_funcionario ?? "",
    setIdFuncionario: (valor) => mudarFiltros({ id_funcionario: valor || undefined, pagina: PAGINA_INICIAL }),
    aging: filtros.aging ?? null,
    setAging: (valor) => mudarFiltros({ aging: valor ?? undefined, pagina: PAGINA_INICIAL }),
    situacao: filtros.situacao ?? null,
    setSituacao: (valor) => mudarFiltros({ situacao: valor ?? undefined, pagina: PAGINA_INICIAL }),
    pagandoId,
    pagarParcela,
    numeroParcela: filtros.numero_parcela ?? null,
    setNumeroParcela: (valor) => mudarFiltros({ numero_parcela: valor ?? undefined, pagina: PAGINA_INICIAL }),
    diaVencimento: filtros.dia_vencimento ?? null,
    setDiaVencimento: (valor) => mudarFiltros({ dia_vencimento: valor ?? undefined, pagina: PAGINA_INICIAL }),
    dataInicial: filtros.data_inicial ?? "",
    setDataInicial: (valor) => mudarFiltros({ data_inicial: valor || undefined, pagina: PAGINA_INICIAL }),
    dataFinal: filtros.data_final ?? "",
    setDataFinal: (valor) => mudarFiltros({ data_final: valor || undefined, pagina: PAGINA_INICIAL }),
    opcoesPdvs: dados?.opcoes.pdvs ?? [],
    opcoesResponsaveis: dados?.opcoes.responsaveis ?? [],
    temFiltrosAtivos: Boolean(
      filtros.busca || filtros.mes_referencia || filtros.situacao || filtros.aging || filtros.numero_parcela ||
      filtros.dia_vencimento || filtros.id_pdv || filtros.id_funcionario ||
      filtros.data_inicial || filtros.data_final,
    ),
    limparFiltros,
    itensAberto,
    clientesInadimplencia,
    pagina: paginacao?.pagina ?? filtros.pagina ?? PAGINA_INICIAL,
    porPagina: paginacao?.por_pagina ?? POR_PAGINA,
    totalItens: paginacao?.total ?? 0,
    totalPaginas: paginacao?.total_paginas ?? 1,
    setPagina: (pagina) => mudarFiltros({ pagina }),
    expandido,
    alternarPlano,
    parcelasDoLead,
    planosCarregando,
    copiarTelefone,
  };
}
