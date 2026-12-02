"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

type Opcao = { id: string; nome: string };

type CobrancaFiltrosProps = {
  mesReferencia: string;
  setMesReferencia: (valor: string) => void;
  aging: "1_30" | "31_60" | "61_mais" | null;
  setAging: (valor: "1_30" | "31_60" | "61_mais" | null) => void;
  busca: string;
  setBusca: (valor: string) => void;
  idPdv: string;
  setIdPdv: (valor: string) => void;
  idFuncionario: string;
  setIdFuncionario: (valor: string) => void;
  dataInicial: string;
  setDataInicial: (valor: string) => void;
  dataFinal: string;
  setDataFinal: (valor: string) => void;
  opcoesPdvs: Opcao[];
  opcoesResponsaveis: Opcao[];
  ativo: "a_vencer" | "em_atraso" | "inadimplencia";
  onLimparFiltros: () => void;
};

const AGING_OPCOES: Array<{ valor: "1_30" | "31_60" | "61_mais"; rotulo: string }> = [
  { valor: "1_30", rotulo: "1–30 dias" },
  { valor: "31_60", rotulo: "31–60 dias" },
  { valor: "61_mais", rotulo: "61+ dias" },
];

export function CobrancaFiltros({
  mesReferencia,
  setMesReferencia,
  aging,
  setAging,
  busca,
  setBusca,
  idPdv,
  setIdPdv,
  idFuncionario,
  setIdFuncionario,
  dataInicial,
  setDataInicial,
  dataFinal,
  setDataFinal,
  opcoesPdvs,
  opcoesResponsaveis,
  ativo,
  onLimparFiltros,
}: CobrancaFiltrosProps) {
  const temFiltros = Boolean(
    mesReferencia || aging || busca || idPdv || idFuncionario || dataInicial || dataFinal,
  );
  const temFiltroAvancado = Boolean(
    mesReferencia || aging || idPdv || idFuncionario || dataInicial || dataFinal,
  );
  const [aberto, setAberto] = useState(temFiltroAvancado);

  // Acompanha filtros restaurados pela URL sem reabrir após uma escolha manual.
  useEffect(() => {
    setAberto(temFiltroAvancado);
  }, [temFiltroAvancado]);

  const contadorAvancados =
    (mesReferencia ? 1 : 0) +
    (aging ? 1 : 0) +
    (idPdv ? 1 : 0) +
    (idFuncionario ? 1 : 0) +
    (dataInicial ? 1 : 0) +
    (dataFinal ? 1 : 0);

  return (
    <section className="flex flex-col gap-3 border-t border-border p-3 [&_button]:min-h-11 [&_input]:min-h-11">
      {/* Toolbar: busca sempre visível e controles do painel avançado */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex w-full flex-col sm:flex-row sm:items-center gap-2">
          <div className="relative w-full sm:w-80 lg:w-96">
            <Search
              className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted"
              aria-hidden="true"
            />
            <Input
              id="filtro-busca"
              placeholder="Buscar cliente ou telefone"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              className="w-full pl-9 tabular-nums placeholder:text-foreground-muted"
              aria-label="Busca"
            />
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setAberto((atual) => !atual)}
            aria-expanded={aberto}
            aria-controls="painel-filtros-avancados"
            className="flex items-center gap-2 shrink-0 transition-transform duration-150 active:scale-[0.96]"
          >
            {aberto ? "Ocultar filtros" : "Mais filtros"}
            {contadorAvancados > 0 && (
              <span className="text-xs font-semibold text-foreground tabular-nums">
                {contadorAvancados}
              </span>
            )}
            <ChevronDown
              className={cn(
                "h-4 w-4 shrink-0 transition-transform duration-150",
                aberto ? "rotate-180" : "",
              )}
            />
          </Button>
          {temFiltros && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                onLimparFiltros();
                setAberto(false);
              }}
              className="shrink-0 active:scale-[0.96]"
            >
              Limpar filtros
            </Button>
          )}
        </div>
      </div>

      {/* Painel avançado: fechado por padrão, aberto quando há filtro avançado */}
      <div
        id="painel-filtros-avancados"
        className={cn("flex flex-col gap-3 border-t border-border pt-3", !aberto ? "hidden" : "")}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6 gap-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="filtro-mes-referencia" className="text-xs font-medium text-foreground">
              Mês referência
            </label>
            <Input
              id="filtro-mes-referencia"
              type="month"
              value={mesReferencia}
              onChange={(e) => setMesReferencia(e.target.value)}
              aria-label="Mês de referência (YYYY-MM)"
            />
          </div>

          {ativo === "em_atraso" ? (
            <fieldset className="flex flex-col gap-1.5 lg:col-span-2 xl:col-span-2">
              <legend className="mb-1.5 text-xs font-medium text-foreground">Aging (atraso)</legend>
              <div className="flex gap-1">
                {AGING_OPCOES.map((opcao) => (
                  <Button
                    key={opcao.valor}
                    size="sm"
                    variant={aging === opcao.valor ? "default" : "outline"}
                    className="flex-1 min-h-11 text-xs transition-transform duration-150 active:scale-[0.96]"
                    onClick={() => setAging(aging === opcao.valor ? null : opcao.valor)}
                    aria-pressed={aging === opcao.valor}
                  >
                    {opcao.rotulo}
                  </Button>
                ))}
              </div>
            </fieldset>
          ) : (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="filtro-pdv" className="text-xs font-medium text-foreground">
                PDV
              </label>
              <Select
                value={idPdv}
                onValueChange={(valor) => setIdPdv(valor ?? "")}
              >
                <SelectTrigger id="filtro-pdv" className="w-full min-h-11">
                  <SelectValue placeholder="Todos os PDVs" />
                </SelectTrigger>
                <SelectContent>
                  {opcoesPdvs.map((opcao) => (
                    <SelectItem key={opcao.id} value={opcao.id}>
                      {opcao.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="filtro-responsavel" className="text-xs font-medium text-foreground">
              Responsável
            </label>
            <Select
              value={idFuncionario}
              onValueChange={(valor) => setIdFuncionario(valor ?? "")}
            >
              <SelectTrigger id="filtro-responsavel" className="w-full min-h-11">
                <SelectValue placeholder="Todos os responsáveis" />
              </SelectTrigger>
              <SelectContent>
                {opcoesResponsaveis.map((opcao) => (
                  <SelectItem key={opcao.id} value={opcao.id}>
                    {opcao.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="filtro-data-inicial" className="text-xs font-medium text-foreground">
              Data inicial
            </label>
            <Input
              id="filtro-data-inicial"
              type="date"
              value={dataInicial}
              onChange={(e) => setDataInicial(e.target.value)}
              aria-label="Data inicial"
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="filtro-data-final" className="text-xs font-medium text-foreground">
              Data final
            </label>
            <Input
              id="filtro-data-final"
              type="date"
              value={dataFinal}
              onChange={(e) => setDataFinal(e.target.value)}
              aria-label="Data final"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
