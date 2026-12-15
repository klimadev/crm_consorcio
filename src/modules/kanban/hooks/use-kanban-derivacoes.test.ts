import { describe, expect, it } from "vitest";
import { leadEstaParado } from "./use-kanban-derivacoes";

const agora = new Date("2026-12-12T12:00:00.000Z").getTime();
const haDias = (dias: number) => new Date(agora - dias * 86_400_000).toISOString();

describe("leadEstaParado (kanban)", () => {
  it("conta lead aberto sem atualização há mais de 3 dias", () => {
    expect(leadEstaParado({ id_estagio: "e1", atualizado_em: haDias(11) }, "ABERTO", agora)).toBe(true);
    expect(leadEstaParado({ id_estagio: "e1", atualizado_em: haDias(3) }, "ABERTO", agora)).toBe(false);
    expect(leadEstaParado({ id_estagio: "e1", atualizado_em: haDias(2) }, "ABERTO", agora)).toBe(false);
  });

  it("nunca conta GANHO/PERDIDO como parado, mesmo antigo (coluna Fechado)", () => {
    expect(leadEstaParado({ id_estagio: "e2", atualizado_em: haDias(90) }, "GANHO", agora)).toBe(false);
    expect(leadEstaParado({ id_estagio: "e3", atualizado_em: haDias(90) }, "PERDIDO", agora)).toBe(false);
  });

  it("tipo FECHADO antigo segue a regra de limite (não é terminal para esta métrica)", () => {
    expect(leadEstaParado({ id_estagio: "e4", atualizado_em: haDias(4) }, "FECHADO", agora)).toBe(true);
    expect(leadEstaParado({ id_estagio: "e4", atualizado_em: haDias(1) }, "FECHADO", agora)).toBe(false);
  });
});
