"use client";

import { Suspense } from "react";
import { ModulePageShell } from "@/components/shared/module-page-shell";
import { CobrancaFilters } from "./components/cobranca-filters";
import { CobrancaHeader } from "./components/cobranca-header";
import { FilaCobranca } from "./components/fila-cobranca";
import { useRecebimentos2 } from "./hooks/use-recebimentos-2";

export function ModuloRecebimentos2() {
  return (
    <Suspense fallback={<div className="h-[560px] rounded-2xl border border-border bg-background-elevated animate-shimmer" />}>
      <PainelRecebimentos2 />
    </Suspense>
  );
}

function PainelRecebimentos2() {
  const vm = useRecebimentos2();

  return (
    <ModulePageShell spacing="lg" className="max-w-[1600px]">
      <CobrancaHeader vm={vm} />
      <CobrancaFilters vm={vm} />
      <FilaCobranca vm={vm} />
    </ModulePageShell>
  );
}
