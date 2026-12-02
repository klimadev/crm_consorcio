"use client";

import { Clock, X, AlertCircle, CheckCircle2 } from "lucide-react";
import { formataData, cn } from "@/lib/utils";
import type { ParcelaCobranca } from "@/lib/api/recebimentos";

// Régua P2–P12: cada item é uma parcela do plano. Texto e ícone acompanham a
// cor para não depender apenas dela (acessibilidade).
// Cores da régua (contrato): paga verde, a vencer amarela, vencida laranja,
// cancelada/abortada vermelha.
const ESTADO_ITEM: Record<
  ParcelaCobranca["status"],
  { rotulo: string; icone: React.ElementType }
> = {
  PAGA: { rotulo: "Paga", icone: CheckCircle2 },
  AGUARDANDO: { rotulo: "A vencer", icone: Clock },
  ATRASADA: { rotulo: "Vencida", icone: AlertCircle },
  CANCELADA: { rotulo: "Cancelada", icone: X },
  ABORTADA: { rotulo: "Cancelada", icone: X },
};

function ParcelaItem({ parcela }: { parcela: ParcelaCobranca }) {
  const { rotulo, icone: Icone } = ESTADO_ITEM[parcela.status];
  const pago = parcela.status === "PAGA";
  const vencida = parcela.status === "ATRASADA";

  return (
    <li
      className={cn(
        "flex flex-col items-center gap-1 px-1.5 py-2 rounded-lg border text-xs font-medium tabular-nums",
        vencida
          ? "border-orange bg-orange/20 text-orange"
          : pago
            ? "border-success bg-success/10 text-success"
            : parcela.status === "AGUARDANDO"
              ? "border-warning bg-warning/10 text-warning"
              : "border-destructive bg-destructive/10 text-destructive",
      )}
      aria-label={`${rotulo} · parcela ${String(parcela.numero_parcela).padStart(2, "0")} de ${parcela.quantidade_total} · vence ${formataData(parcela.data_vencimento)}`}
    >
      <Icone className="h-3.5 w-3.5" aria-hidden="true" />
      <span className="leading-none">P{String(parcela.numero_parcela).padStart(2, "0")}</span>
      <span className="text-xs opacity-80 leading-none tabular-nums">{rotulo}</span>
    </li>
  );
}

type ReguaParcelasProps = {
  parcelas: ParcelaCobranca[];
  className?: string;
};

// Exatamente P2 a P12: 11 células possíveis. P1 fica fora da cobrança.
export function ReguaParcelas({ parcelas, className }: ReguaParcelasProps) {
  const visiveis = parcelas
    .filter((p) => p.numero_parcela >= 2 && p.numero_parcela <= 12)
    .sort((a, b) => a.numero_parcela - b.numero_parcela);

  return (
    <ol
      className={cn("grid grid-cols-4 sm:grid-cols-6 xl:grid-cols-11 gap-1", className)}
      aria-label="Régua de parcelas P2–P12"
    >
      {visiveis.map((parcela) => (
        <ParcelaItem key={parcela.id_parcela} parcela={parcela} />
      ))}
    </ol>
  );
}
