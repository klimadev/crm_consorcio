import { AlertTriangle, Ban, CheckCircle2, CircleDashed, Clock3, Loader2 } from "lucide-react";
import type { ParcelaCobranca } from "@/lib/api/recebimentos";
import { cn, formataData } from "@/lib/utils";

const STATUS = {
  PAGA: { rotulo: "Paga", icone: CheckCircle2, classe: "border-success/25 bg-success/10 text-success" },
  AGUARDANDO: { rotulo: "A vencer", icone: Clock3, classe: "border-warning/25 bg-warning/10 text-warning" },
  ATRASADA: { rotulo: "Vencida", icone: AlertTriangle, classe: "border-orange/30 bg-orange/10 text-orange" },
  CANCELADA: { rotulo: "Cancelada", icone: Ban, classe: "border-destructive/25 bg-destructive/10 text-destructive" },
  ABORTADA: { rotulo: "Cancelada", icone: Ban, classe: "border-destructive/25 bg-destructive/10 text-destructive" },
} as const;

export function ReguaPlano({ parcelas, carregando, selecionada, onSelecionar }: {
  parcelas: ParcelaCobranca[];
  carregando: boolean;
  selecionada: number | null;
  onSelecionar: (numero: number | null) => void;
}) {
  if (carregando) {
    return (
      <output className="flex min-h-20 items-center gap-2 text-sm text-foreground-muted" aria-live="polite">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Carregando régua P2–P12...
      </output>
    );
  }

  const porNumero = new Map(parcelas.map((parcela) => [parcela.numero_parcela, parcela]));

  return (
    <div className="overflow-x-auto pb-1">
      <ol className="grid min-w-[820px] grid-cols-11 gap-1.5" aria-label="Régua completa das parcelas P2 até P12">
        {Array.from({ length: 11 }, (_, indice) => {
          const numero = indice + 2;
          const parcela = porNumero.get(numero);
          const estado = parcela ? STATUS[parcela.status] : null;
          const Icone = estado?.icone ?? CircleDashed;
          const numeroFormatado = String(numero).padStart(2, "0");

          const ativa = selecionada === numero;
          return (
            <li key={numero}>
              <button
                type="button"
                onClick={() => onSelecionar(ativa ? null : numero)}
                aria-pressed={ativa}
                className={cn(
                  "flex min-h-[76px] w-full cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border px-1 py-2 text-center transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  estado?.classe ?? "border-dashed border-border bg-background-elevated text-foreground-disabled",
                  ativa && "ring-2 ring-accent",
                )}
                aria-label={parcela && estado
                  ? `P${numeroFormatado}: ${estado.rotulo}, vencimento ${formataData(parcela.data_vencimento)}`
                  : `P${numeroFormatado}: parcela não gerada`}
                title={parcela ? `Vencimento: ${formataData(parcela.data_vencimento)}` : "Parcela não gerada"}
              >
                <Icone className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="text-xs font-bold tabular-nums">P{numeroFormatado}</span>
                <span className="text-[10px] font-medium leading-tight">{estado?.rotulo ?? "Não gerada"}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
