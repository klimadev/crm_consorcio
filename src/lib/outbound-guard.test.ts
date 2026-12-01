import { afterEach, describe, expect, it, vi } from "vitest";
import {
  criarFetchComBloqueioOutbound,
  instalarBloqueioOutbound,
} from "@/lib/outbound-guard";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("bloqueio de outbound", () => {
  it("mantem o fetch original quando a flag nao esta ativa", () => {
    expect.hasAssertions();
    const fetchBase = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchBase);
    vi.stubEnv("CRM_DISABLE_OUTBOUND", "false");

    instalarBloqueioOutbound();

    expect(globalThis.fetch).toBe(fetchBase);
  });

  it("instala o bloqueio somente quando a flag esta ativa", async () => {
    expect.hasAssertions();
    const fetchBase = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchBase);
    vi.stubEnv("CRM_DISABLE_OUTBOUND", "true");

    instalarBloqueioOutbound();

    expect(globalThis.fetch).not.toBe(fetchBase);
    await expect(fetch("https://api.evolution.test")).rejects.toThrow(
      "Outbound externo desabilitado",
    );
    expect(fetchBase).not.toHaveBeenCalled();
  });

  it("bloqueia origem externa antes de chamar fetch", async () => {
    expect.hasAssertions();
    const fetchBase = vi.fn<typeof fetch>();
    const fetchProtegido = criarFetchComBloqueioOutbound(fetchBase, {});

    await expect(
      fetchProtegido("https://api.openai.com/v1/models"),
    ).rejects.toThrow("Outbound externo desabilitado");
    expect(fetchBase).not.toHaveBeenCalled();
  });

  it("aceita somente origens explicitamente permitidas", async () => {
    expect.hasAssertions();
    const fetchBase = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 204 }));
    const fetchProtegido = criarFetchComBloqueioOutbound(fetchBase, {
      CRM_OUTBOUND_ALLOWED_ORIGINS: "http://localhost:3334, http://127.0.0.1:3334",
    });

    await fetchProtegido(new Request("http://localhost:3334/api/health"));
    await fetchProtegido(new URL("http://127.0.0.1:3334/api/health"));

    expect(fetchBase).toHaveBeenCalledTimes(2);
  });

  it("nao segue redirects para uma origem externa", async () => {
    expect.hasAssertions();
    const fetchBase = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { Location: "https://externo.test/dados" },
      }),
    );
    const fetchProtegido = criarFetchComBloqueioOutbound(fetchBase, {
      CRM_OUTBOUND_ALLOWED_ORIGINS: "http://localhost:3334",
    });

    const resposta = await fetchProtegido("http://localhost:3334/redireciona");

    expect(resposta.status).toBe(302);
    expect(fetchBase).toHaveBeenCalledWith(
      "http://localhost:3334/redireciona",
      expect.objectContaining({ redirect: "manual" }),
    );
  });

  it("nao aceita origem parecida nem porta diferente", async () => {
    expect.hasAssertions();
    const fetchBase = vi.fn<typeof fetch>();
    const fetchProtegido = criarFetchComBloqueioOutbound(fetchBase, {
      CRM_OUTBOUND_ALLOWED_ORIGINS: "http://localhost:3334",
    });

    await expect(fetchProtegido("http://localhost:8080")).rejects.toThrow(
      "Outbound externo desabilitado",
    );
    await expect(fetchProtegido("http://localhost.evil.test:3334")).rejects.toThrow(
      "Outbound externo desabilitado",
    );
    expect(fetchBase).not.toHaveBeenCalled();
  });
});
