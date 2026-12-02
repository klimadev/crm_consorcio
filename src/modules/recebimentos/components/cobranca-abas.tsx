"use client";

import { AlertCircle, Clock, Users } from "lucide-react";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { AbaCobranca } from "@/lib/api/recebimentos";

const ABA_LABELS: Record<
  AbaCobranca,
  { rotulo: string; descricao: string; icone: React.ElementType }
> = {
  a_vencer: { rotulo: "A vencer", descricao: "Ver parcelas futuras", icone: Clock },
  em_atraso: { rotulo: "Em atraso", descricao: "Ver parcelas vencidas", icone: AlertCircle },
  inadimplencia: {
    rotulo: "Inadimplência",
    descricao: "Ver clientes com pendências no mês atual ou anterior",
    icone: Users,
  },
};

type CobrancaAbasProps = {
  aba: AbaCobranca;
  setAba: (aba: AbaCobranca) => void;
  contadores: { a_vencer: number; em_atraso: number; inadimplencia: number };
};

export function CobrancaAbas({ aba, setAba, contadores }: CobrancaAbasProps) {
  return (
    <section className="bg-background-surface p-1">
      <Tabs
        value={aba}
        onValueChange={(valor) => setAba(valor as AbaCobranca)}
        orientation="horizontal"
      >
        <TabsList className="grid h-12 w-full grid-cols-3 border-none bg-background-surface p-0 sm:h-11">
          {(["a_vencer", "em_atraso", "inadimplencia"] as AbaCobranca[]).map((chave) => {
            const { rotulo, descricao, icone: Icone } = ABA_LABELS[chave];
            const contador =
              chave === "a_vencer"
                ? contadores.a_vencer
                : chave === "em_atraso"
                  ? contadores.em_atraso
                  : contadores.inadimplencia;
            const ativo = aba === chave;
            return (
              <TabsTrigger
                key={chave}
                value={chave}
                className={cn(
                  "flex min-h-11 w-full min-w-0 items-center justify-center gap-1 whitespace-nowrap border border-transparent px-1 py-2 text-xs font-medium transition-[color,background-color,border-color,box-shadow] duration-150 sm:px-2 sm:text-sm",
                  ativo
                    ? "border-primary/45 bg-primary/10 text-foreground shadow-sm"
                    : "text-foreground-muted hover:bg-muted/50 hover:text-foreground",
                )}
                aria-pressed={ativo}
                title={descricao}
              >
                <Icone className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="tabular-nums">{rotulo}</span>
                <Badge
                  variant={ativo ? "secondary" : "default"}
                  className="shrink-0 px-1.5 py-0.5 text-xs leading-none tabular-nums"
                >
                  {contador}
                </Badge>
              </TabsTrigger>
            );
          })}
        </TabsList>
        <TabsContent value="a_vencer" className="pt-0 border-none" />
        <TabsContent value="em_atraso" className="pt-0 border-none" />
        <TabsContent value="inadimplencia" className="pt-0 border-none" />
      </Tabs>
    </section>
  );
}
