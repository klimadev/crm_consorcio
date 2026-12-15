import { describe, expect, it, vi, beforeEach } from "vitest";

import { prisma } from "@/lib/prisma";
import { consultarRecebidosPorFuncionario } from "@/lib/financeiro/consultas-recebimentos";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    $queryRawUnsafe: vi.fn<[unknown, ...unknown[]], Promise<unknown>>(),
  },
}));

const empresa = "emp-1";
const inicial = new Date("2026-11-01T00:00:00.000Z");
const final = new Date("2026-11-30T00:00:00.000Z");

const linha = (
  id_funcionario: string,
  recebidos_valor: number,
  recebidos_quantidade: number,
) => ({ id_funcionario, recebidos_valor, recebidos_quantidade });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(prisma.$queryRawUnsafe).mockResolvedValue([
    linha("f1", 1500.5, 3),
    linha("f2", 900, 2),
  ]);
});

describe("consultarRecebidosPorFuncionario", () => {
  it("agrupa pelo funcionário do lead, soma valor/quantidade, ordena desc por valor, só PAGA no período", async () => {
    const resultado = await consultarRecebidosPorFuncionario(prisma, {
      idEmpresa: empresa,
      dataInicial: inicial,
      dataFinal: final,
      idFuncionario: null,
      idPdv: null,
    });

    expect(resultado).toEqual([
      { id_funcionario: "f1", recebidos_valor: 1500.5, recebidos_quantidade: 3 },
      { id_funcionario: "f2", recebidos_valor: 900, recebidos_quantidade: 2 },
    ]);

    const chamada = vi.mocked(prisma.$queryRawUnsafe).mock.calls[0];
    const sql = String(chamada[0]);
    expect(sql).toContain('INNER JOIN "Lead" l ON l.id = p.id_lead');
    expect(sql).toContain("p.status = 'PAGA'");
    expect(sql).toContain("p.data_pagamento IS NOT NULL");
    expect(sql).toContain("p.data_pagamento >= ?");
    expect(sql).toContain("p.data_pagamento <= ?");
    expect(sql).toContain("GROUP BY l.id_funcionario");
    expect(sql).toContain("ORDER BY recebidos_valor DESC");
    expect(sql).toContain("l.id_funcionario IS NOT NULL");
    expect(sql).not.toContain("busca");
    // Parâmetros parametrizados: datas como epoch ms (armazenamento DATETIME do SQLite)
    expect(chamada.slice(1)).toEqual([empresa, inicial.getTime(), final.getTime()]);
  });

  it("sem datas, filtra apenas empresa e status pago", async () => {
    await consultarRecebidosPorFuncionario(prisma, { idEmpresa: empresa });
    const chamada = vi.mocked(prisma.$queryRawUnsafe).mock.calls[0];
    const sql = String(chamada[0]);
    expect(sql).not.toMatch(/data_pagamento (>=|<=)/);
    expect(chamada.slice(1)).toEqual([empresa]);
  });

  it("com id_funcionario, vincula o filtro e traz só esse funcionário", async () => {
    vi.mocked(prisma.$queryRawUnsafe).mockResolvedValue([linha("f2", 900, 2)]);
    const resultado = await consultarRecebidosPorFuncionario(prisma, {
      idEmpresa: empresa,
      idFuncionario: "f2",
    });
    expect(resultado).toEqual([
      { id_funcionario: "f2", recebidos_valor: 900, recebidos_quantidade: 2 },
    ]);
    const chamada = vi.mocked(prisma.$queryRawUnsafe).mock.calls[0];
    const sql = String(chamada[0]);
    expect(sql).toContain("l.id_funcionario = ?");
    expect(chamada.slice(1)).toEqual([empresa, "f2"]);
  });

  it("com id_pdv, faz junção ao funcionário e filtra o PDV", async () => {
    await consultarRecebidosPorFuncionario(prisma, { idEmpresa: empresa, idPdv: "p1" });
    const chamada = vi.mocked(prisma.$queryRawUnsafe).mock.calls[0];
    const sql = String(chamada[0]);
    expect(sql).toContain('LEFT JOIN "Funcionario" f ON f.id = l.id_funcionario');
    expect(sql).toContain("f.id_pdv = ?");
    expect(chamada.slice(1)).toEqual([empresa, "p1"]);
  });

  it("sem recebimentos, retorna array vazio", async () => {
    vi.mocked(prisma.$queryRawUnsafe).mockResolvedValue([]);
    const resultado = await consultarRecebidosPorFuncionario(prisma, {
      idEmpresa: empresa,
      dataInicial: inicial,
      dataFinal: final,
    });
    expect(resultado).toEqual([]);
  });
});
