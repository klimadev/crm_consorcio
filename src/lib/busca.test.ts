import { describe, expect, it } from "vitest";
import { correspondeBusca, normalizarTextoParaBusca } from "./busca";
import { semAcentoSql, termoLikeSemAcento } from "./busca-sql";

describe("normalizarTextoParaBusca", () => {
  it("remove acentos (João, José, ação, coração, ç)", () => {
    expect(normalizarTextoParaBusca("João")).toBe("joao");
    expect(normalizarTextoParaBusca("JOSÉ")).toBe("jose");
    expect(normalizarTextoParaBusca("ação")).toBe("acao");
    expect(normalizarTextoParaBusca("coração")).toBe("coracao");
    expect(normalizarTextoParaBusca("Conceição")).toBe("conceicao");
  });

  it("baixa caixa e colapsa espacos", () => {
    expect(normalizarTextoParaBusca("  João   Silva  ")).toBe("joao silva");
    expect(normalizarTextoParaBusca("maria\n\t  clara")).toBe("maria clara");
  });

  it("termo so com acentos combinantes normaliza para vazio", () => {
    expect(normalizarTextoParaBusca("́")).toBe("");
    expect(normalizarTextoParaBusca("   ")).toBe("");
  });
});

describe("correspondeBusca", () => {
  it.each([
    ["João", "joao"],
    ["JOÃO", "joao"],
    ["José", "jose"],
    ["JOSÉ", "JOSE"],
    ["ação", "acao"],
    ["coração", "coracao"],
    ["Conceição", "conceicao"],
    ["São Paulo", "sao paulo"],
    ["João", "joão"], // termo nao normalizado: funcao normaliza defensivamente
    ["João", "  JoAo  "],
    ["(11) 99999-9999", "99999"],
  ])("casa %s com %s", (valor, termo) => {
    expect(correspondeBusca(valor, termo)).toBe(true);
  });

  it("nao casa termo ausente", () => {
    expect(correspondeBusca("João", "silva")).toBe(false);
    expect(correspondeBusca("Maria", "joao")).toBe(false);
  });

  it("valor vazio/null/undefined nunca casa", () => {
    expect(correspondeBusca("", "joao")).toBe(false);
    expect(correspondeBusca(null, "joao")).toBe(false);
    expect(correspondeBusca(undefined, "joao")).toBe(false);
    expect(correspondeBusca("", "")).toBe(false);
    expect(correspondeBusca(null, "")).toBe(false);
  });

  it("termo vazio (ou que normaliza para vazio) casa valor presente", () => {
    expect(correspondeBusca("João", "")).toBe(true);
    expect(correspondeBusca("João", "   ")).toBe(true);
    expect(correspondeBusca("João", "́")).toBe(true);
  });
});

describe("semAcentoSql / termoLikeSemAcento", () => {
  it("gera cadeia REPLACE sobre LOWER(coluna)", () => {
    const sql = semAcentoSql("l.nome").sql;
    expect(sql).toContain("LOWER(l.nome)");
    expect(sql).toContain("REPLACE");
  });

  it("rejeita coluna fora do padrao alias.campo", () => {
    expect(() => semAcentoSql("nome")).toThrow();
    expect(() => semAcentoSql("l.nome; DROP TABLE lead")).toThrow();
  });

  it("termoLikeSemAcento envolve o termo normalizado em %", () => {
    expect(termoLikeSemAcento("João")).toBe("%joao%");
    expect(termoLikeSemAcento("  JOSÉ ")).toBe("%jose%");
  });
});
