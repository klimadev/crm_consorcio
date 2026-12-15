import { describe, expect, it } from "vitest";
import { CATALOGO_MCP } from "@/lib/mcp/catalogo";
import {
  avaliarExecucaoTool,
  obterConfiguracaoMcp,
} from "@/lib/mcp/configuracao";
import { contextoMcp } from "@/lib/contexto-operacao";
import { whereLeadsPorPerfil } from "@/lib/permissoes";
import { IDENTIDADES_TESTE } from "@/test/fixtures/autorizacao";

describe("paridade CONTA_EMPRESA e funcionário ADMINISTRADOR", () => {
  it("tem a mesma decisão nas 66 capabilities e preserva titulares distintos", () => {
    expect.hasAssertions();

    const empresa = IDENTIDADES_TESTE.CONTA_EMPRESA;
    const admin = IDENTIDADES_TESTE.ADMINISTRADOR;
    const contextoEmpresa = contextoMcp({
      sessao: empresa.sessao,
      titular: { id: empresa.id_titular, tipo: empresa.tipo_titular },
      idChaveApi: "chave-conta-empresa",
    });
    const contextoAdmin = contextoMcp({
      sessao: admin.sessao,
      titular: { id: admin.id_titular, tipo: admin.tipo_titular },
      idChaveApi: "chave-funcionario-admin",
    });
    const configuracao = obterConfiguracaoMcp({
      MCP_ENABLED: "true",
      MCP_MODE: "full_write",
      MCP_TOOLS_ENABLED: CATALOGO_MCP.map((tool) => tool.nome).join(","),
    });
    const toolsDoAgente = new Set(CATALOGO_MCP.map((tool) => tool.nome));

    for (const tool of CATALOGO_MCP) {
      const empresaResultado = avaliarExecucaoTool({
        configuracao,
        tool,
        perfil: contextoEmpresa.perfil,
        toolsDoAgente,
        autonomia: "AUTONOMA",
        possuiAprovacao: true,
      });
      const adminResultado = avaliarExecucaoTool({
        configuracao,
        tool,
        perfil: contextoAdmin.perfil,
        toolsDoAgente,
        autonomia: "AUTONOMA",
        possuiAprovacao: true,
      });
      expect(adminResultado).toStrictEqual(empresaResultado);
    }

    expect(contextoEmpresa.perfil).toBe("EMPRESA");
    expect(contextoAdmin.perfil).toBe("EMPRESA");
    expect(contextoAdmin.id_titular).not.toBe(contextoEmpresa.id_titular);
    expect(contextoAdmin.tipo_titular).toBe("FUNCIONARIO");
    expect(contextoEmpresa.tipo_titular).toBe("CONTA_EMPRESA");
  });

  it("ignora o PDV do funcionário ADMINISTRADOR no escopo de leads", async () => {
    expect.hasAssertions();

    const [conta, admin] = await Promise.all([
      whereLeadsPorPerfil(IDENTIDADES_TESTE.CONTA_EMPRESA.sessao),
      whereLeadsPorPerfil(IDENTIDADES_TESTE.ADMINISTRADOR.sessao),
    ]);

    expect(admin).toStrictEqual(conta);
    expect(admin).toStrictEqual({ id_empresa: IDENTIDADES_TESTE.ADMINISTRADOR.sessao.id_empresa });
  });
});
