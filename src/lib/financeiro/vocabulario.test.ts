import { describe, expect, it } from "vitest";

import type { StatusParcela } from "@/lib/api/parcelas";
import { ROTULOS_STATUS, INDICADOR_INADIMPLENCIA } from "@/lib/financeiro/vocabulario";

describe("vocabulario (cores compartilhadas)", () => {
  it("PAGA usa tom success", () => {
    expect(ROTULOS_STATUS.PAGA.tom).toBe("success");
  });

  it("AGUARDANDO usa tom warning (laranja claro)", () => {
    expect(ROTULOS_STATUS.AGUARDANDO.tom).toBe("warning");
  });

  it("CANCELADA e ABORTADA usam tom destructive", () => {
    expect(ROTULOS_STATUS.CANCELADA.tom).toBe("destructive");
    expect(ROTULOS_STATUS.ABORTADA.tom).toBe("destructive");
  });

  it("indicador agregado laranja nao e sexto StatusParcela", () => {
    const chavesStatus: (keyof typeof ROTULOS_STATUS)[] = Object.keys(ROTULOS_STATUS) as (keyof typeof ROTULOS_STATUS)[];
    expect(chaveEhStatusParcela(chavesStatus)).toBe(true);
    expect(chavesStatus.length).toBe(5);
    expect("INDICADOR_INADIMPLENCIA" in ROTULOS_STATUS).toBe(false);
  });

  it("INDICADOR_INADIMPLENCIA usa tom warning com cores laranja e texto de vencidas", () => {
    expect(INDICADOR_INADIMPLENCIA.tom).toBe("warning");
    expect(INDICADOR_INADIMPLENCIA.rotulo).toBe("Inadimplente");
    expect(INDICADOR_INADIMPLENCIA.classeBadge).toBe("border-orange/25 bg-orange/10 text-orange");
    expect(INDICADOR_INADIMPLENCIA.cor).toBe("var(--orange)");
    expect(INDICADOR_INADIMPLENCIA.descricao).toBe("2 ou mais parcelas vencidas");
  });
});

function chaveEhStatusParcela(chaves: string[]): boolean {
  const validos: StatusParcela[] = ["AGUARDANDO", "ATRASADA", "PAGA", "CANCELADA", "ABORTADA"];
  return chaves.every((c) => validos.includes(c as StatusParcela));
}
