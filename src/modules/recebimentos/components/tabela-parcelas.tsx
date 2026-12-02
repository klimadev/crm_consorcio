"use client";

import { Fragment } from "react";
import { ChevronDown, Copy } from "lucide-react";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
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

type TabelaParcelasProps = {
  itens: ParcelaCobranca[];
  _aba: "a_vencer" | "em_atraso";
  expandido: string | null;
  setExpandido: (idLead: string | null) => void;
  copiarTelefone: (telefone: string) => void;
  carregarParcelasDoLead: (idLead: string) => Promise<void>;
  parcelasDoLead: Record<string, ParcelaCobranca[]>;
  carregando?: boolean;
};

export function TabelaParcelas({
  itens,
  _aba,
  expandido,
  setExpandido,
  copiarTelefone,
  carregarParcelasDoLead,
  parcelasDoLead,
  carregando = false,
}: TabelaParcelasProps) {
  return (
    <div className="rounded-2xl border border-border bg-background-surface overflow-hidden">
      <Table>
        <TableHeader className="bg-background-elevated">
          <TableRow>
            <TableHead className="text-left font-medium text-foreground-muted tabular-nums">
              Cliente
            </TableHead>
            <TableHead className="text-left font-medium text-foreground-muted tabular-nums">
              Telefone
            </TableHead>
            <TableHead className="text-left font-medium text-foreground-muted tabular-nums">
              Parcela
            </TableHead>
            <TableHead className="text-left font-medium text-foreground-muted tabular-nums">
              Competência
            </TableHead>
            <TableHead className="text-left font-medium text-foreground-muted tabular-nums">
              Vencimento
            </TableHead>
            <TableHead className="text-left font-medium text-foreground-muted tabular-nums">
              Indicador
            </TableHead>
            <TableHead className="text-left font-medium text-foreground-muted tabular-nums">Ação</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {carregando ? (
            <TableRow>
              <TableCell colSpan={7}>
                <div className="h-20 w-full rounded-lg bg-muted" />
              </TableCell>
            </TableRow>
          ) : itens.length === 0 ? (
            <TableRow>
              <TableCell colSpan={7} className="text-center text-foreground-muted py-8">
                Nenhuma parcela neste filtro.
              </TableCell>
            </TableRow>
          ) : (
            itens.map((parcela) => {
              const linhaAberta = expandido === parcela.id_parcela;
              const regra = parcelasDoLead[parcela.id_lead] ?? [parcela];
              const [ano, mes] = String(parcela.mes_referencia).split("-");
              const competencia = `${MESES_PT[Number(mes) - 1]}/${ano}`;
              const vencimento = new Date(parcela.data_vencimento).toLocaleDateString("pt-BR", {
                timeZone: "America/Sao_Paulo",
              });

              return (
                <Fragment key={parcela.id_parcela}>
                  <TableRow className="group transition-colors duration-150 hover:bg-muted/30">
                    <TableCell className="py-2 font-medium text-foreground tabular-nums">
                      {parcela.nome}
                    </TableCell>
                    <TableCell className="py-2 text-foreground tabular-nums">
                      <div className="flex items-center gap-2">
                        <span>{parcela.telefone}</span>
                        <Button
                          size="sm"
                          className="min-h-10 shrink-0 px-2 text-xs"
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
                    </TableCell>
                    <TableCell className="py-2 font-semibold text-foreground tabular-nums">
                      P{String(parcela.numero_parcela).padStart(2, "0")}/{parcela.quantidade_total}
                    </TableCell>
                    <TableCell className="py-2 text-foreground-muted tabular-nums">
                      {competencia}
                    </TableCell>
                    <TableCell className="py-2 text-foreground tabular-nums">
                      <div className="text-sm leading-none tabular-nums">{vencimento}</div>
                      <div className="mt-1 text-xs leading-4 text-foreground-muted tabular-nums">
                        {descreveDias(parcela)}
                      </div>
                    </TableCell>
                    <TableCell className="py-2 text-foreground-muted">
                      <IndicadorCobrancaBadge indicador={parcela.indicador} />
                    </TableCell>
                    <TableCell className="py-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="min-h-10 w-full transition-transform duration-150 active:scale-[0.96]"
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandido(linhaAberta ? null : parcela.id_parcela);
                          if (!linhaAberta) {
                            void carregarParcelasDoLead(parcela.id_lead);
                          }
                        }}
                        aria-expanded={linhaAberta}
                        aria-controls={`regua-${parcela.id_parcela}`}
                        aria-label={linhaAberta ? "Ocultar parcelas" : "Ver parcelas"}
                      >
                        {linhaAberta ? "Ocultar parcelas" : "Ver parcelas"}
                        <ChevronDown
                          className={`ml-1 h-3.5 w-3.5 shrink-0 transition-transform duration-150 ${linhaAberta ? "rotate-180" : ""}`}
                          aria-hidden="true"
                        />
                      </Button>
                    </TableCell>
                  </TableRow>

                  {linhaAberta && (
                    <TableRow>
                      <TableCell colSpan={7} className="p-0">
                        <div className="border-t border-border bg-background-elevated/40 p-4" id={`regua-${parcela.id_parcela}`}>
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-xs font-medium text-foreground-muted">
                              Régua P2–P12
                            </span>
                            <span className="text-xs text-foreground-muted tabular-nums">
                              {regra.length} parcelas
                            </span>
                          </div>
                          <ReguaParcelas parcelas={regra} />
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })
          )}
        </TableBody>
      </Table>
    </div>
  );
}
