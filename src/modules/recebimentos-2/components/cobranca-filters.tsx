"use client";

import { CalendarDays, Search, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { AgingCobranca, UseRecebimentos2Return } from "../types";

export function CobrancaFilters({ vm }: { vm: UseRecebimentos2Return }) {
  const quantidadeFiltros = [
    vm.busca,
    vm.mesReferencia,
    vm.situacao,
    vm.idPdv,
    vm.idFuncionario,
    vm.aging,
    vm.numeroParcela,
    vm.diaVencimento,
    vm.dataInicial,
    vm.dataFinal,
  ].filter(Boolean).length;

  return (
    <section className="rounded-2xl border border-border bg-background-surface p-4 sm:p-5" aria-labelledby="titulo-filtros-cobranca">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-foreground-muted" aria-hidden="true" />
          <h2 id="titulo-filtros-cobranca" className="text-sm font-semibold text-foreground">Refinar fila</h2>
          {quantidadeFiltros > 0 ? (
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
              {quantidadeFiltros} {quantidadeFiltros === 1 ? "ativo" : "ativos"}
            </span>
          ) : null}
        </div>
        {vm.temFiltrosAtivos ? (
          <Button type="button" variant="ghost" size="sm" className="min-h-11 cursor-pointer" onClick={vm.limparFiltros}>
            <X className="h-4 w-4" aria-hidden="true" /> Limpar filtros
          </Button>
        ) : null}
      </div>

      <form onSubmit={(event) => event.preventDefault()} className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <div className="space-y-1.5 md:col-span-2 xl:col-span-1">
          <label htmlFor="busca-cobranca" className="text-xs font-semibold text-foreground">Cliente ou telefone</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted" aria-hidden="true" />
            <Input
              id="busca-cobranca"
              type="search"
              value={vm.busca}
              onChange={(event) => vm.setBusca(event.target.value)}
              placeholder="Digite para buscar"
              autoComplete="off"
              className="min-h-11 pl-9"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="mes-referencia" className="text-xs font-semibold text-foreground">Mês de referência</label>
          <Input
            id="mes-referencia"
            type="month"
            value={vm.mesReferencia}
            onChange={(event) => vm.setMesReferencia(event.target.value)}
            className="min-h-11"
          />
          <p className="text-[11px] text-foreground-muted">Vazio mostra todas as competências.</p>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="pdv-cobranca" className="text-xs font-semibold text-foreground">PDV</label>
          <Select value={vm.idPdv || "todos"} onValueChange={(valor) => vm.setIdPdv(valor === "todos" ? "" : valor)}>
            <SelectTrigger id="pdv-cobranca" className="min-h-11 w-full">
              <SelectValue placeholder="Todos os PDVs" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos os PDVs</SelectItem>
              {vm.opcoesPdvs.map((pdv) => <SelectItem key={pdv.id} value={pdv.id}>{pdv.nome}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="responsavel-cobranca" className="text-xs font-semibold text-foreground">Responsável</label>
          <Select value={vm.idFuncionario || "todos"} onValueChange={(valor) => vm.setIdFuncionario(valor === "todos" ? "" : valor)}>
            <SelectTrigger id="responsavel-cobranca" className="min-h-11 w-full">
              <SelectValue placeholder="Toda a equipe" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Toda a equipe</SelectItem>
              {vm.opcoesResponsaveis.map((responsavel) => (
                <SelectItem key={responsavel.id} value={responsavel.id}>{responsavel.nome}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5 md:col-span-2 xl:col-span-1">
          <label htmlFor="numero-parcela-cobranca" className="text-xs font-semibold text-foreground">Parcela</label>
          <Select
            value={vm.numeroParcela === null ? "todas" : String(vm.numeroParcela)}
            onValueChange={(valor) => vm.setNumeroParcela(valor === "todas" ? null : Number(valor))}
          >
            <SelectTrigger id="numero-parcela-cobranca" className="min-h-11 w-full">
              <SelectValue placeholder="Todas as parcelas" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas (P2 a P12)</SelectItem>
              {[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((numero) => (
                <SelectItem key={numero} value={String(numero)}>
                  Parcela P{numero}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5 md:col-span-2 xl:col-span-1">
          <label htmlFor="situacao-cobranca" className="text-xs font-semibold text-foreground">Situação do cliente</label>
          <Select
            value={vm.situacao ?? "todos"}
            onValueChange={(valor) => vm.setSituacao(
              valor === "em_dia" || valor === "em_atraso" ? valor : null,
            )}
          >
            <SelectTrigger id="situacao-cobranca" className="min-h-11 w-full">
              <SelectValue placeholder="Todas as situações" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todas as situações</SelectItem>
              <SelectItem value="em_atraso">Em atraso</SelectItem>
              <SelectItem value="em_dia">Em dia</SelectItem>
            </SelectContent>
          </Select>
          <p className="text-[11px] text-foreground-muted">Combinável com a aba e com a parcela (ex.: só a P3 de quem está em dia).</p>
        </div>

        {vm.aba === "em_atraso" ? (
          <div className="space-y-1.5 md:col-span-2 xl:col-span-4 xl:max-w-sm">
            <label htmlFor="aging-cobranca" className="text-xs font-semibold text-foreground">Tempo de atraso</label>
            <Select
              value={vm.aging ?? "todos"}
              onValueChange={(valor) => vm.setAging(valor === "todos" ? null : valor as Exclude<AgingCobranca, null>)}
            >
              <SelectTrigger id="aging-cobranca" className="min-h-11 w-full">
                <SelectValue placeholder="Qualquer atraso" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Qualquer atraso</SelectItem>
                <SelectItem value="1_30">1 a 30 dias</SelectItem>
                <SelectItem value="31_60">31 a 60 dias</SelectItem>
                <SelectItem value="61_mais">61 dias ou mais</SelectItem>
              </SelectContent>
            </Select>
          </div>
        ) : null}

          <div className="space-y-1.5 md:col-span-2 xl:col-span-4 xl:max-w-sm">
            <label htmlFor="dia-vencimento-cobranca" className="text-xs font-semibold text-foreground">Dia do vencimento</label>
            <Select
              value={vm.diaVencimento === null ? "todos" : String(vm.diaVencimento)}
              onValueChange={(valor) => vm.setDiaVencimento(valor === "todos" ? null : (Number(valor) as 15 | 20))}
            >
              <SelectTrigger id="dia-vencimento-cobranca" className="min-h-11 w-full">
                <SelectValue placeholder="Qualquer dia" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Qualquer dia</SelectItem>
                <SelectItem value="15">Dia 15</SelectItem>
                <SelectItem value="20">Dia 20</SelectItem>
              </SelectContent>
            </Select>
          </div>
      </form>

      <details className="group mt-4 rounded-xl border border-border bg-background-elevated" open={Boolean(vm.dataInicial || vm.dataFinal)}>
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-4 text-xs font-semibold text-foreground-muted transition-colors hover:text-foreground">
          <CalendarDays className="h-4 w-4" aria-hidden="true" /> Período personalizado de vencimento
          <span className="ml-auto text-[11px] font-normal group-open:hidden">Opcional</span>
        </summary>
        <div className="grid grid-cols-1 gap-4 border-t border-border p-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="data-inicial-cobranca" className="text-xs font-semibold text-foreground">Vencimento inicial</label>
            <Input id="data-inicial-cobranca" type="date" value={vm.dataInicial} max={vm.dataFinal || undefined} onChange={(event) => vm.setDataInicial(event.target.value)} className="min-h-11" />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="data-final-cobranca" className="text-xs font-semibold text-foreground">Vencimento final</label>
            <Input id="data-final-cobranca" type="date" value={vm.dataFinal} min={vm.dataInicial || undefined} onChange={(event) => vm.setDataFinal(event.target.value)} className="min-h-11" />
          </div>
        </div>
      </details>
    </section>
  );
}
