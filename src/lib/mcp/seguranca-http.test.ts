import { describe, expect, it } from "vitest";
import { validarRequisicaoMcp } from "@/lib/mcp/seguranca-http";

function entrada(headers: Record<string, string> = {}) {
  return {
    method: "POST",
    url: "https://crm.example.com/api/mcp",
    headers,
    ambiente: {
      NODE_ENV: "development",
      MCP_ALLOWED_HOSTS: "crm.example.com",
      MCP_ALLOWED_ORIGINS: "https://app.example.com",
    },
  };
}

describe("segurança HTTP MCP", () => {
  it("exige Bearer com desafio padronizado", () => {
    expect.hasAssertions();

    expect(validarRequisicaoMcp(entrada())).toStrictEqual({
      ok: false,
      status: 401,
      erro: "Não autenticado.",
      headers: { "WWW-Authenticate": "Bearer" },
    });
  });

  it("aceita Bearer e Host/Origin permitidos", () => {
    expect.hasAssertions();

    expect(validarRequisicaoMcp(entrada({
      host: "crm.example.com",
      origin: "https://app.example.com",
      authorization: "Bearer segredo",
      "content-length": "100",
    }))).toStrictEqual({ ok: true, bearer: "segredo" });
  });

  it("rejeita Host e Origin fora da allowlist", () => {
    expect.hasAssertions();

    expect(validarRequisicaoMcp(entrada({
      host: "evil.example.com",
      authorization: "Bearer segredo",
    }))).toMatchObject({ ok: false, status: 403 });
    expect(validarRequisicaoMcp(entrada({
      host: "crm.example.com",
      origin: "https://evil.example.com",
      authorization: "Bearer segredo",
    }))).toMatchObject({ ok: false, status: 403 });
  });

  it("rejeita body excessivo antes do protocolo", () => {
    expect.hasAssertions();

    expect(validarRequisicaoMcp(entrada({
      host: "crm.example.com",
      authorization: "Bearer segredo",
      "content-length": String(16 * 1024 * 1024),
    }))).toMatchObject({ ok: false, status: 413 });
  });

  it("exige HTTPS em produção", () => {
    expect.hasAssertions();
    const request = entrada({
      host: "crm.example.com",
      authorization: "Bearer segredo",
    });
    request.url = "http://crm.example.com/api/mcp";
    request.ambiente.NODE_ENV = "production";

    expect(validarRequisicaoMcp(request)).toMatchObject({
      ok: false,
      status: 400,
      erro: "HTTPS obrigatório.",
    });
  });

  it("permite HTTP somente em staging loopback", () => {
    expect.hasAssertions();
    const request = entrada({
      host: "127.0.0.1:3334",
      authorization: "Bearer segredo",
    });
    request.url = "http://127.0.0.1:3334/api/mcp";
    request.ambiente.NODE_ENV = "production";
    request.ambiente.CRM_ENV = "staging";
    request.ambiente.MCP_ALLOWED_HOSTS = "127.0.0.1:3334";

    expect(validarRequisicaoMcp(request)).toStrictEqual({ ok: true, bearer: "segredo" });

    request.url = "http://0.0.0.0:3334/api/mcp";
    expect(validarRequisicaoMcp(request)).toStrictEqual({ ok: true, bearer: "segredo" });

    request.url = "http://staging.example.com/api/mcp";
    request.headers.host = "staging.example.com";
    expect(validarRequisicaoMcp(request)).toMatchObject({
      ok: false,
      status: 400,
      erro: "HTTPS obrigatório.",
    });
  });

  it("rejeita métodos fora do transporte", () => {
    expect.hasAssertions();
    const request = entrada({
      host: "crm.example.com",
      authorization: "Bearer segredo",
    });
    request.method = "PUT";

    expect(validarRequisicaoMcp(request)).toMatchObject({ ok: false, status: 405 });
  });
});
