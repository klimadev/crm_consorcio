import { describe, expect, it } from "vitest";
import { resolverFaixaPeriodo, resolverPeriodoHumanizado } from "./periodo";

// agora fixo: 2026-12-12 (sexta) meio-dia local

function isoLocal(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const AGORA = new Date(2026, 11, 12, 12, 0, 0);

describe("resolverPeriodoHumanizado", () => {
  it("ultimos 30 dias inclui hoje e volta 29 dias", () => {
    const r = resolverPeriodoHumanizado("ultimos 30 dias", AGORA)!;
    expect(isoLocal(r.inicio)).toBe("2026-11-13");
    expect(isoLocal(r.fim)).toBe("2026-12-12");
  });

  it("ultimos 32 dias (bug de borda: cruza o mes)", () => {
    const r = resolverPeriodoHumanizado("últimos 32 dias", AGORA)!;
    expect(isoLocal(r.inicio)).toBe("2026-11-11");
    expect(r.fim.getTime() - r.inicio.getTime()).toBeGreaterThan(31 * 86400000 - 3600000);
  });

  it("ultimas 2 semanas e ultimos 3 meses", () => {
    const s = resolverPeriodoHumanizado("ultimas 2 semanas", AGORA)!;
    expect(isoLocal(s.inicio)).toBe("2026-11-29");
    const m = resolverPeriodoHumanizado("ultimos 3 meses", AGORA)!;
    expect(isoLocal(m.inicio)).toBe("2026-10-01");
  });

  it("este mes / mes passado / este ano", () => {
    expect(isoLocal(resolverPeriodoHumanizado("este mês", AGORA)!.inicio)).toBe("2026-12-01");
    expect(isoLocal(resolverPeriodoHumanizado("mês passado", AGORA)!.fim)).toBe("2026-11-30");
    expect(isoLocal(resolverPeriodoHumanizado("este ano", AGORA)!.inicio)).toBe("2026-01-01");
  });

  it("trimestre passado (out-dez e o atual Q4, volta T3 jul-set)", () => {
    const r = resolverPeriodoHumanizado("trimestre passado", AGORA)!;
    expect(isoLocal(r.inicio)).toBe("2026-07-01");
    expect(isoLocal(r.fim)).toBe("2026-09-30");
  });

  it("nome de mes com e sem ano + ISO YYYY-MM", () => {
    expect(isoLocal(resolverPeriodoHumanizado("abril de 2026", AGORA)!.inicio)).toBe("2026-04-01");
    expect(isoLocal(resolverPeriodoHumanizado("2026-04", AGORA)!.fim)).toBe("2026-04-30");
    expect(isoLocal(resolverPeriodoHumanizado("novembro", AGORA)!.inicio)).toBe("2026-11-01");
  });

  it("intervalo explicito DD/MM/AAAA a DD/MM/AAAA", () => {
    const r = resolverPeriodoHumanizado("01/11/2026 a 12/12/2026", AGORA)!;
    expect(isoLocal(r.inicio)).toBe("2026-11-01");
    expect(isoLocal(r.fim)).toBe("2026-12-12");
  });

  it("expressao desconhecida devolve null (nunca chuta data)", () => {
    expect(resolverPeriodoHumanizado("recentemente", AGORA)).toBeNull();
    expect(resolverPeriodoHumanizado("faz um tempinho", AGORA)).toBeNull();
    expect(resolverPeriodoHumanizado("ultimos 0 dias", AGORA)).toBeNull();
  });
});

describe("resolverFaixaPeriodo", () => {
  it("periodo humano prevalece e erro e estruturado", () => {
    expect(resolverFaixaPeriodo({ periodo: "ultimos 30 dias" }).faixa).not.toBeNull();
    const erro = resolverFaixaPeriodo({ periodo: "recentemente" });
    expect(erro.erro).toContain("Periodo nao reconhecido");
  });

  it("mes_referencia ISO continua funcionando", () => {
    const r = resolverFaixaPeriodo({ mes_referencia: "2026-04" });
    expect(r.faixa ? isoLocal(r.faixa.inicio) : "").toBe("2026-04-01");
  });
});
