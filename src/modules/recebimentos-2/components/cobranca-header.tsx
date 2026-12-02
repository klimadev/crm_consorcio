"use client";

import {
  AlertTriangle,
  Ban,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Layers3,
  RefreshCw,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import type { AbaCobranca } from "@/lib/api/recebimentos";
import type { UseRecebimentos2Return } from "../types";

const ABAS: Array<{
  valor: AbaCobranca;
  ordem: string;
  titulo: string;
  descricao: string;
  icone: LucideIcon;
}> = [
  { valor: "a_vencer", ordem: "01", titulo: "A vencer", descricao: "Agenda futura", icone: CalendarClock },
  { valor: "em_atraso", ordem: "02", titulo: "Em atraso", descricao: "Vencidas, por aging", icone: AlertTriangle },
  { valor: "inadimplencia", ordem: "03", titulo: "Inadimplência", descricao: "Clientes, não parcelas", icone: Users },
];

const LEGENDA = [
  { rotulo: "Paga", icone: CheckCircle2, classe: "border-success/25 bg-success/10 text-success" },
  { rotulo: "A vencer", icone: Clock3, classe: "border-warning/25 bg-warning/10 text-warning" },
  { rotulo: "2+ em aberto", icone: AlertTriangle, classe: "border-orange/30 bg-orange/10 text-orange" },
  { rotulo: "Cancelada", icone: Ban, classe: "border-destructive/25 bg-destructive/10 text-destructive" },
];

export function CobrancaHeader({ vm }: { vm: UseRecebimentos2Return }) {
  return (
    <header className="overflow-hidden rounded-2xl border border-border bg-background-surface">
      <div className="flex flex-col gap-4 px-5 pb-5 pt-16 sm:flex-row sm:items-start sm:justify-between sm:p-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="info" className="uppercase tracking-[0.12em]">Setor de recebimento</Badge>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground-muted">
              <Layers3 className="h-3.5 w-3.5" aria-hidden="true" /> P2 até P12
            </span>
          </div>
          <h1 className="mt-3 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
            Fila de cobrança
          </h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-foreground-muted">
            Priorize o contato, confira o vencimento e abra a régua do plano sem perder o contexto do cliente.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          className="min-h-11 shrink-0 cursor-pointer self-start"
          onClick={() => void vm.recarregar()}
          disabled={vm.carregando}
        >
          <RefreshCw className={cn("h-4 w-4", vm.carregando && "animate-spin")} aria-hidden="true" />
          {vm.carregando ? "Atualizando" : "Atualizar fila"}
        </Button>
      </div>

      <Tabs value={vm.aba} onValueChange={(valor) => vm.setAba(valor as AbaCobranca)}>
        <TabsList className="grid h-auto w-full grid-cols-1 gap-0 rounded-none border-y border-border bg-background-elevated p-0 sm:grid-cols-3">
          {ABAS.map(({ valor, ordem, titulo, descricao, icone: Icone }) => {
            const ativo = vm.aba === valor;
            return (
              <TabsTrigger
                key={valor}
                value={valor}
                className={cn(
                  "group flex min-h-[76px] cursor-pointer items-center justify-start gap-2 rounded-none border-b border-border px-3 py-3 text-left shadow-none last:border-b-0 sm:border-b-0 sm:border-r sm:last:border-r-0 xl:gap-3 xl:px-5",
                  ativo ? "bg-background-surface text-foreground" : "bg-transparent text-foreground-muted hover:bg-muted/50",
                )}
              >
                <span className={cn(
                  "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border",
                  ativo ? "border-primary/25 bg-primary/10 text-primary" : "border-border bg-background-surface text-foreground-muted",
                )}>
                  <Icone className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="text-[10px] font-bold tracking-[0.16em] text-foreground-disabled">{ordem}</span>
                    <span className="text-[13px] font-semibold xl:text-sm">{titulo}</span>
                  </span>
                  <span className="mt-0.5 block text-xs font-normal text-foreground-muted">{descricao}</span>
                </span>
                <Badge variant={ativo ? "info" : "default"} className="shrink-0 tabular-nums">
                  {vm.contadores[valor]}
                </Badge>
              </TabsTrigger>
            );
          })}
        </TabsList>
      </Tabs>

      <div className="flex flex-col gap-2 px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <ul className="flex flex-wrap gap-x-4 gap-y-2" aria-label="Legenda de situação das parcelas">
          {LEGENDA.map(({ rotulo, icone: Icone, classe }) => (
            <li key={rotulo} className={cn("inline-flex items-center gap-1.5 rounded-full border px-2 py-1 text-[11px] font-semibold", classe)}>
              <Icone className="h-3 w-3" aria-hidden="true" /> {rotulo}
            </li>
          ))}
        </ul>
        <p className="text-[11px] text-foreground-muted">Abra um cliente para ver pagas e canceladas.</p>
      </div>
    </header>
  );
}
