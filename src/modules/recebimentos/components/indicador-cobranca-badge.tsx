import { AlertTriangle, Clock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { IndicadorCobranca } from "@/lib/api/recebimentos";

const ESTILOS: Record<
  IndicadorCobranca,
  { rotulo: string; classe: string; icone: typeof Clock }
> = {
  a_vencer: {
    rotulo: "A vencer",
    classe: "border-warning/25 bg-warning/10 text-warning",
    icone: Clock,
  },
  em_atraso: {
    rotulo: "1 vencida",
    classe: "border-orange/25 bg-orange/10 text-orange",
    icone: AlertTriangle,
  },
  duas_em_aberto: {
    rotulo: "2+ vencidas",
    classe: "border-orange/50 bg-orange/20 text-orange",
    icone: AlertTriangle,
  },
};

export function IndicadorCobrancaBadge({
  indicador,
  className,
}: {
  indicador: IndicadorCobranca;
  className?: string;
}) {
  const { rotulo, classe, icone: Icone } = ESTILOS[indicador];

  return (
    <Badge variant="outline" className={cn("gap-1 text-xs tabular-nums", classe, className)}>
      <Icone className="h-3 w-3" aria-hidden="true" />
      {rotulo}
    </Badge>
  );
}
