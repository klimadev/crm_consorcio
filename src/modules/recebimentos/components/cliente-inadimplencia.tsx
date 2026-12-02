"use client";

import { ChevronDown, Copy, Phone, AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { IndicadorCobrancaBadge } from "./indicador-cobranca-badge";
import { ReguaParcelas } from "./regua-parcelas";
import type { ClienteInadimplencia, ParcelaCobranca } from "@/lib/api/recebimentos";
import { cn, descreveDataRelativa } from "@/lib/utils";

type ClienteInadimplenciaProps = {
  cliente: ClienteInadimplencia;
  estaExpandido: boolean;
  alternar: () => void;
  copiarTelefone: (telefone: string) => void;
  carregarParcelasDoLead: (idLead: string) => Promise<void>;
  parcelasDoLead: Record<string, ParcelaCobranca[]>;
};

export function ClienteInadimplencia({
  cliente,
  estaExpandido,
  alternar,
  copiarTelefone,
  carregarParcelasDoLead,
  parcelasDoLead,
}: ClienteInadimplenciaProps) {
  const primeiro = cliente.parcelas[0];
  // cliente.parcelas traz só vencidas; a régua completa P2–P12 é carregada lazy.
  const regra = parcelasDoLead[cliente.id_lead] ?? cliente.parcelas;

  return (
    <article className="rounded-xl border border-border bg-background-surface overflow-hidden">
      <div className="px-4 py-3 bg-background-elevated border-b border-border">
        <div className="flex items-start justify-between gap-3">
          <h3 className="min-w-0 text-balance text-sm font-semibold text-foreground">
            {cliente.nome}
          </h3>
          <IndicadorCobrancaBadge indicador={cliente.indicador} className="shrink-0" />
        </div>
        <div className="mt-1 flex items-center gap-2">
          <Phone className="h-3.5 w-3.5 shrink-0 text-foreground-muted" aria-hidden="true" />
          <span
            id={`tel-inad-${cliente.id_lead}`}
            className="whitespace-nowrap text-sm text-foreground-muted"
          >
            {cliente.telefone}
          </span>
          <Button
            size="sm"
            className="ml-auto min-h-11 shrink-0 px-3 text-xs"
            variant="ghost"
            onClick={(e) => {
              e.stopPropagation();
              copiarTelefone(cliente.telefone);
            }}
            aria-label={`Copiar telefone de ${cliente.nome}`}
            title="Copiar telefone"
          >
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            Copiar
          </Button>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-foreground-muted tabular-nums">
          <span className="flex items-center gap-1">
            <AlertTriangle className="h-3 w-3" aria-hidden="true" />
            vencidas: {cliente.quantidade_pendentes}
          </span>
          {primeiro && (
            <span className="text-pretty">
              primeiro vencimento {descreveDataRelativa(primeiro.data_vencimento)}
            </span>
          )}
        </div>
      </div>

      <div className="px-4 py-2 border-b border-border bg-background-surface">
        <Button
          size="sm"
          variant="outline"
          className="min-h-11 w-full transition-transform duration-150 active:scale-[0.96]"
          onClick={(e) => {
            e.stopPropagation();
            alternar();
            if (!estaExpandido) {
              void carregarParcelasDoLead(cliente.id_lead);
            }
          }}
          aria-expanded={estaExpandido}
          aria-controls={`regua-inad-${cliente.id_lead}`}
        >
          {estaExpandido ? "Ocultar parcelas" : "Ver parcelas"}
          <ChevronDown
            className={`ml-1 h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${estaExpandido ? "rotate-180" : ""}`}
            aria-hidden="true"
          />
        </Button>
      </div>

      {estaExpandido && (
        <section className="px-4 py-3 border-t border-border bg-background-surface" id={`regua-inad-${cliente.id_lead}`}>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            {cliente.parcelas.map((parcela) => {
              const estado =
                parcela.status === "PAGA"
                  ? "paga"
                  : parcela.status === "ATRASADA"
                    ? "atrasada"
                    : parcela.status === "AGUARDANDO"
                      ? "avencer"
                      : "cancelada";
              return (
                <Badge
                  key={parcela.id_parcela}
                  variant={
                    estado === "paga"
                      ? "success"
                      : estado === "atrasada" || estado === "avencer"
                        ? "warning"
                        : "error"
                  }
                  className={cn(
                    "text-xs tabular-nums",
                    estado === "atrasada" && "border-orange/25 bg-orange/10 text-orange",
                    estado === "avencer" && "border-warning/25 bg-warning/10 text-warning",
                  )}
                >
                  {estado === "paga"
                    ? `Paga ${parcela.numero_parcela}`
                    : estado === "atrasada"
                      ? `Vencida ${parcela.numero_parcela}`
                      : estado === "avencer"
                        ? `A vencer ${parcela.numero_parcela}`
                        : `Cancelada ${parcela.numero_parcela}`}
                </Badge>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-xs font-medium text-foreground-muted">Régua P2–P12</span>
            <span className="text-xs text-foreground-muted tabular-nums">
              {regra.length} parcelas
            </span>
          </div>
          <ReguaParcelas parcelas={regra} />
        </section>
      )}
    </article>
  );
}
