"use client";

import { ChevronDown, Copy, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IndicadorCobrancaBadge } from "./indicador-cobranca-badge";
import { ReguaParcelas } from "./regua-parcelas";
import type { ParcelaCobranca } from "@/lib/api/recebimentos";
const MESES_PT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];


// Dias em atraso: "13 dias"/"1 dia". A vencer: "em 13 dias"/"hoje".
function descreveDias(parcela: ParcelaCobranca): string {
  const d = parcela.dias;
  if (parcela.status === "ATRASADA") {
    if (d === 1) return "1 dia";
    return `${d} dias`;
  }
  if (d === 0) return "hoje";
  return `em ${d} dias`;
}

type CartaoClienteMobileProps = {
  parcela: ParcelaCobranca;
  estaExpandido: boolean;
  alternar: () => void;
  copiarTelefone: (telefone: string) => void;
  carregarParcelasDoLead: (idLead: string) => Promise<void>;
  parcelasDoLead: Record<string, ParcelaCobranca[]>;
};

export function CartaoClienteMobile({
  parcela,
  estaExpandido,
  alternar,
  copiarTelefone,
  carregarParcelasDoLead,
  parcelasDoLead,
}: CartaoClienteMobileProps) {
  const vencimento = new Date(parcela.data_vencimento).toLocaleDateString("pt-BR", {
    timeZone: "America/Sao_Paulo",
  });
  const [ano, mes] = String(parcela.mes_referencia).split("-");
  const competencia = `${MESES_PT[Number(mes) - 1]}/${ano}`;
  const regra = parcelasDoLead[parcela.id_lead] ?? [parcela];

  return (
    <article className="rounded-xl border border-border bg-background-surface overflow-hidden">
      <div className="flex flex-col gap-2">
        <div className="px-4 py-3 bg-background-elevated border-b border-border">
          <div className="flex items-start justify-between gap-3">
            <h3 className="min-w-0 text-balance text-sm font-semibold text-foreground">
              {parcela.nome}
            </h3>
            <IndicadorCobrancaBadge indicador={parcela.indicador} className="shrink-0" />
          </div>
          <div className="mt-1 flex items-center gap-2">
            <Phone className="h-3.5 w-3.5 shrink-0 text-foreground-muted" aria-hidden="true" />
            <span
              id={`tel-cartao-${parcela.id_parcela}`}
              className="whitespace-nowrap text-sm text-foreground-muted"
            >
              {parcela.telefone}
            </span>
            <Button
              size="sm"
              className="ml-auto min-h-11 shrink-0 px-3 text-xs"
              variant="ghost"
              onClick={(e) => {
                e.stopPropagation();
                copiarTelefone(parcela.telefone);
              }}
              aria-label={`Copiar telefone de ${parcela.nome}`}
              title="Copiar telefone"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              Copiar
            </Button>
          </div>
          <div className="mt-2 grid grid-cols-3 sm:grid-cols-4 gap-2 text-xs tabular-nums">
            <div className="flex flex-col gap-0.5">
              <span className="text-foreground font-medium">
                P{String(parcela.numero_parcela).padStart(2, "0")}/{parcela.quantidade_total}
              </span>
              <span className="text-foreground-muted text-pretty">Parcela</span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-foreground font-medium">{competencia}</span>
              <span className="text-foreground-muted text-pretty">Competência</span>
            </div>
            <div className="flex flex-col gap-0.5">
              <span className="text-foreground font-medium">{vencimento}</span>
              <span className="text-foreground-muted">{descreveDias(parcela)}</span>
              <span className="text-foreground-muted text-pretty">Vencimento</span>
            </div>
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
                void carregarParcelasDoLead(parcela.id_lead);
              }
            }}
            aria-expanded={estaExpandido}
            aria-controls={`regua-mobile-${parcela.id_parcela}`}
          >
            {estaExpandido ? "Ocultar parcelas" : "Ver parcelas"}
            <ChevronDown
              className={`ml-1 h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${estaExpandido ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          </Button>
        </div>

        {estaExpandido && (
          <div className="px-4 py-3 border-t border-border bg-background-surface" id={`regua-mobile-${parcela.id_parcela}`}>
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="text-xs font-medium text-foreground-muted">Régua P2–P12</span>
              <span className="text-xs text-foreground-muted tabular-nums">
                {regra.length} parcelas
              </span>
            </div>
            <ReguaParcelas parcelas={regra} />
          </div>
        )}
      </div>
    </article>
  );
}
