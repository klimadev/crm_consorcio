import { describe, expect, it } from "vitest";
import {
  contextoMcp,
  contextoWebDaSessao,
  sessaoDoContexto,
} from "@/lib/contexto-operacao";
import { IDENTIDADES_TESTE } from "@/test/fixtures/autorizacao";

const sessaoEmpresa = {
  id_usuario: "empresa-1",
  id_empresa: "empresa-1",
  perfil: "EMPRESA" as const,
  id_pdv: null,
};

const sessaoAdministrador = {
  id_usuario: "funcionario-admin-1",
  id_empresa: "empresa-1",
  perfil: "EMPRESA" as const,
  id_pdv: "pdv-1",
};

describe("ContextoOperacao", () => {
  it("preserva autoridade administrativa e titulares distintos", () => {
    expect.hasAssertions();

    const empresa = contextoWebDaSessao(sessaoEmpresa, {
      id: "empresa-1",
      tipo: "CONTA_EMPRESA",
    }, "correlation-empresa");
    const administrador = contextoWebDaSessao(sessaoAdministrador, {
      id: "funcionario-admin-1",
      tipo: "FUNCIONARIO",
    }, "correlation-admin");

    expect(empresa.perfil).toBe(administrador.perfil);
    expect(empresa.id_empresa).toBe(administrador.id_empresa);
    expect(sessaoDoContexto(empresa)).toStrictEqual(sessaoEmpresa);
    expect(sessaoDoContexto(administrador)).toStrictEqual(sessaoAdministrador);
    expect(empresa.id_titular).not.toBe(administrador.id_titular);
    expect(empresa.tipo_titular).toBe("CONTA_EMPRESA");
    expect(administrador.tipo_titular).toBe("FUNCIONARIO");
  });

  it("mantem empresas e titulares isolados na matriz de fixtures", () => {
    expect.hasAssertions();

    const empresaA = contextoMcp({
      sessao: IDENTIDADES_TESTE.CONTA_EMPRESA.sessao,
      titular: {
        id: IDENTIDADES_TESTE.CONTA_EMPRESA.id_titular,
        tipo: IDENTIDADES_TESTE.CONTA_EMPRESA.tipo_titular,
      },
      idChaveApi: "chave-empresa-a",
    });
    const empresaB = contextoMcp({
      sessao: IDENTIDADES_TESTE.EMPRESA_B.sessao,
      titular: {
        id: IDENTIDADES_TESTE.EMPRESA_B.id_titular,
        tipo: IDENTIDADES_TESTE.EMPRESA_B.tipo_titular,
      },
      idChaveApi: "chave-empresa-b",
    });

    expect(empresaA.id_empresa).not.toBe(empresaB.id_empresa);
    expect(empresaA.id_chave_api).not.toBe(empresaB.id_chave_api);
    expect(empresaA.id_titular).not.toBe(empresaB.id_titular);
    expect(IDENTIDADES_TESTE.INATIVO.ativo).toBe(false);
    expect(IDENTIDADES_TESTE.GERENTE_SEM_PDV.sessao.id_pdv).toBeNull();
  });

  it("mantem a mesma identidade entre web e MCP sem permitir outbound pelo MCP", () => {
    expect.hasAssertions();

    const web = contextoWebDaSessao(sessaoAdministrador, {
      id: "funcionario-admin-1",
      tipo: "FUNCIONARIO",
    }, "correlation-web");
    const mcp = contextoMcp({
      sessao: sessaoAdministrador,
      titular: { id: "funcionario-admin-1", tipo: "FUNCIONARIO" },
      idChaveApi: "chave-1",
      idAgente: "agente-1",
      correlationId: "correlation-mcp",
    });

    expect(sessaoDoContexto(mcp)).toStrictEqual(sessaoDoContexto(web));
    expect(mcp.id_titular).toBe(web.id_titular);
    expect(mcp.tipo_titular).toBe(web.tipo_titular);
    expect(mcp.id_chave_api).toBe("chave-1");
    expect(mcp.id_agente).toBe("agente-1");
    expect(mcp.origem).toBe("MCP");
    expect(mcp.permitir_outbound_whatsapp).toBe(false);
    expect(web.permitir_outbound_whatsapp).toBe(true);
  });
});
