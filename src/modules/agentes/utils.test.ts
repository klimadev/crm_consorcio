import { describe, expect, it } from "vitest";
import { parseArgumentosJson } from "./utils";

describe("parseArgumentosJson", () => {
  it("aceita somente objetos JSON", () => {
    expect(parseArgumentosJson("")).toEqual({ ok: true, valor: {} });
    expect(parseArgumentosJson('{"id":"lead-1"}')).toEqual({ ok: true, valor: { id: "lead-1" } });
    expect(parseArgumentosJson("[]").ok).toBe(false);
    expect(parseArgumentosJson("null").ok).toBe(false);
    expect(parseArgumentosJson("{").ok).toBe(false);
  });
});
