"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";

type CobrancaPaginacaoProps = {
  pagina: number;
  totalPaginas: number;
  totalItens: number;
  porPagina: number;
  setPagina: (pagina: number) => void;
  disabled?: boolean;
};

export function CobrancaPaginacao({
  pagina,
  totalPaginas,
  totalItens,
  porPagina,
  setPagina,
  disabled = false,
}: CobrancaPaginacaoProps) {
  const temPaginas = totalPaginas > 1;
  const inicial = (pagina - 1) * porPagina + 1;
  const final = Math.min(pagina * porPagina, totalItens);

  if (!temPaginas && totalItens === 0) return null;

  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs tabular-nums">
      <span className="text-foreground-muted">
        Exibindo {totalItens > 0 ? inicial : 0}–{final} de {totalItens}
      </span>
      <div className="flex items-center gap-1">
        <Button
          size="sm"
          className="min-h-11 min-w-11"
          variant="outline"
          onClick={() => setPagina(Math.max(1, pagina - 1))}
          disabled={disabled || pagina === 1}
          aria-label="Página anterior"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </Button>
        <Button
          size="sm"
          className="min-h-11 min-w-11"
          variant={pagina === totalPaginas ? "outline" : "default"}
          disabled={disabled || pagina === totalPaginas}
          aria-label={`Página ${pagina} de ${totalPaginas}`}
        >
          {pagina}
        </Button>
        <Button
          size="sm"
          className="min-h-11 min-w-11"
          variant="outline"
          onClick={() => setPagina(Math.min(totalPaginas, pagina + 1))}
          disabled={disabled || pagina === totalPaginas}
          aria-label="Próxima página"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
