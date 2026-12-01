import { describe, expect, it, vi } from "vitest";

const { transaction } = vi.hoisted(() => ({ transaction: vi.fn<any>() }));

vi.mock("@prisma/client", () => ({
  PrismaClient: class {
    $transaction = transaction;
  },
}));

import { executarComTransacaoPrisma, executarEmDryRunPrisma, prisma } from "@/lib/prisma";

describe("dry-run transacional do Prisma", () => {
  it("preserva o resultado e reverte inclusive transações aninhadas", async () => {
    let commit = false;
    let rollback = false;
    const tx = { marca: "transacao-externa" };
    transaction.mockImplementationOnce(async (callback: (client: typeof tx) => Promise<unknown>) => {
      try {
        await callback(tx);
        commit = true;
      } catch (erro) {
        rollback = true;
        throw erro;
      }
    });

    const resultado = await executarEmDryRunPrisma(async () => {
      const aninhado = await prisma.$transaction(async (client) => {
        expect(client).toBe(tx);
        return "dominio-aninhado";
      });
      expect(transaction).toHaveBeenCalledOnce();
      return { ok: true as const, dados: { lead: aninhado } };
    });

    expect(resultado).toEqual({ ok: true, dados: { lead: "dominio-aninhado" } });
    expect(commit).toBe(false);
    expect(rollback).toBe(true);
  });

  it("mantém o domínio real no tx até a finalização, inclusive transações aninhadas", async () => {
    let commit = false;
    const tx = {
      lead: { update: vi.fn<any>().mockResolvedValue({ id: "lead-1" }) },
    };
    transaction.mockImplementationOnce(async (callback: (client: typeof tx) => Promise<unknown>) => {
      const resultado = await executarComTransacaoPrisma(tx, () => callback(tx));
      commit = true;
      return resultado;
    });

    const resultado = await prisma.$transaction(async (client) => {
      await prisma.lead.update({ where: { id: "lead-1" }, data: { nome: "Novo" } });
      expect(client).toBe(tx);
      expect(commit).toBe(false);
      return "finalizado";
    });

    expect(resultado).toBe("finalizado");
    expect(tx.lead.update).toHaveBeenCalledOnce();
    expect(commit).toBe(true);
  });
});
