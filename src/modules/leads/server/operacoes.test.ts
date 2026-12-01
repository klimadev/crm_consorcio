import { describe, expect, it, vi } from "vitest";
import type { CasoDeUso, ContextoOperacao } from "@/lib/dominio";
import { executarComAuditoriaLeads } from "./operacoes";

const contexto: ContextoOperacao = {
  id_usuario: "func-1", id_titular: "func-1", tipo_titular: "FUNCIONARIO",
  id_empresa: "emp-1", perfil: "EMPRESA", id_pdv: null,
  id_chave_api: "key-1", id_agente: null, origem: "MCP", correlation_id: "corr-1",
  permitir_outbound_whatsapp: false,
};

describe("auditoria injetável das operações de leads", () => {
  it("recebe somente metadados da operação concluída e preserva o resultado", async () => {
    const operacao: CasoDeUso<unknown, { id: string }> = {
      executar: vi.fn<any>().mockResolvedValue({ ok: true, dados: { id: "lead-1" } }),
    };
    const auditar = vi.fn<any>().mockResolvedValue(undefined);

    const resultado = await executarComAuditoriaLeads(operacao, contexto, {}, "atualizar", auditar);

    expect(resultado).toEqual({ ok: true, dados: { id: "lead-1" } });
    expect(auditar).toHaveBeenCalledWith({
      operacao: "atualizar", contexto, resultado: "SUCESSO",
    });
  });

  it("propaga o código de negação sem expor argumentos", async () => {
    const operacao: CasoDeUso<unknown, never> = {
      executar: vi.fn<any>().mockResolvedValue({ ok: false, codigo: "SEM_PERMISSAO", erro: "Sem permissão." }),
    };
    const auditar = vi.fn<any>().mockResolvedValue(undefined);

    await executarComAuditoriaLeads(operacao, contexto, { segredo: "não auditar" }, "excluir", auditar);

    expect(auditar).toHaveBeenCalledWith({
      operacao: "excluir", contexto, resultado: "ERRO", codigo: "SEM_PERMISSAO",
    });
  });
});
