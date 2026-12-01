import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/permissoes", () => ({
  exigirSessao: vi.fn<(...args: never[]) => unknown>(),
  whereLeadsPorPerfil: vi.fn<(...args: never[]) => unknown>(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    lead: {
      findFirst: vi.fn<(...args: never[]) => unknown>(),
      updateMany: vi.fn<(...args: never[]) => unknown>(),
    },
    funcionario: {
      findFirst: vi.fn<(...args: never[]) => unknown>(),
    },
    transferenciaLead: {
      findFirst: vi.fn<(...args: never[]) => unknown>(),
      create: vi.fn<(...args: never[]) => unknown>(),
      update: vi.fn<(...args: never[]) => unknown>(),
      updateMany: vi.fn<(...args: never[]) => unknown>(),
    },
    $transaction: vi.fn<(...args: never[]) => unknown>(),
  },
}));

import { DELETE, PATCH, POST } from "@/app/api/leads/[id]/transferencia/route";
import { exigirSessao, whereLeadsPorPerfil } from "@/lib/permissoes";
import { prisma } from "@/lib/prisma";

const contexto = { params: Promise.resolve({ id: "lead-1" }) };

function requisicao(metodo: "POST" | "PATCH" | "DELETE", body?: unknown) {
  return new Request(`http://localhost/api/leads/lead-1/transferencia`, {
    method: metodo,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as never;
}

function autenticar(perfil: "EMPRESA" | "GERENTE" | "COLABORADOR", idUsuario = "origem-1") {
  vi.mocked(exigirSessao).mockResolvedValue({
    erro: null,
    sessao: {
      id_usuario: idUsuario,
      id_empresa: "empresa-1",
      perfil,
      id_pdv: "pdv-1",
    },
  });
}

describe("transferencia de lead", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-26T12:00:00.000Z"));
    autenticar("COLABORADOR");
    vi.mocked(whereLeadsPorPerfil).mockResolvedValue({ id_empresa: "empresa-1" });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["EMPRESA", "POST", POST],
    ["EMPRESA", "PATCH", PATCH],
    ["EMPRESA", "DELETE", DELETE],
    ["GERENTE", "POST", POST],
    ["GERENTE", "PATCH", PATCH],
    ["GERENTE", "DELETE", DELETE],
  ] as const)("retorna 403 para %s em %s", async (perfil, metodo, handler) => {
    autenticar(perfil);
    const body = metodo === "POST"
      ? { id_funcionario_destino: "destino-1" }
      : metodo === "PATCH"
        ? { acao: "ACEITAR" }
        : undefined;

    const resposta = await handler(requisicao(metodo, body), contexto);

    expect(resposta.status).toBe(403);
  });

  it("cria transferencia PENDENTE para a origem e destino do mesmo PDV", async () => {
    vi.mocked(prisma.lead.findFirst).mockResolvedValue({
      id: "lead-1",
      id_funcionario: "origem-1",
      id_empresa: "empresa-1",
    } as never);
    vi.mocked(prisma.funcionario.findFirst).mockResolvedValue({
      id: "destino-1",
      id_pdv: "pdv-1",
      nome: "Destino",
    } as never);
    vi.mocked(prisma.transferenciaLead.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.transferenciaLead.create).mockResolvedValue({
      id: "transferencia-1",
      status: "PENDENTE",
      criado_em: new Date("2026-11-26T12:00:00.000Z"),
      funcionario_origem: { id: "origem-1", nome: "Origem" },
      funcionario_destino: { id: "destino-1", nome: "Destino" },
    } as never);

    const resposta = await POST(
      requisicao("POST", { id_funcionario_destino: "destino-1" }),
      contexto,
    );
    const json = await resposta.json();

    expect(resposta.status).toBe(201);
    expect(json.status).toBe("PENDENTE");
    expect(prisma.transferenciaLead.create).toHaveBeenCalledWith(expect.objectContaining({
      data: {
        id_lead: "lead-1",
        id_funcionario_origem: "origem-1",
        id_funcionario_destino: "destino-1",
        status: "PENDENTE",
      },
    }));
  });

  it("retorna 400 ao criar para destino de outro PDV", async () => {
    vi.mocked(prisma.lead.findFirst).mockResolvedValue({
      id: "lead-1",
      id_funcionario: "origem-1",
      id_empresa: "empresa-1",
    } as never);
    vi.mocked(prisma.funcionario.findFirst).mockResolvedValue({
      id: "destino-1",
      id_pdv: "pdv-2",
      nome: "Destino",
    } as never);

    const resposta = await POST(
      requisicao("POST", { id_funcionario_destino: "destino-1" }),
      contexto,
    );

    expect(resposta.status).toBe(400);
    expect(prisma.transferenciaLead.create).not.toHaveBeenCalled();
  });

  it("retorna 409 quando o lead ja tem transferencia pendente", async () => {
    vi.mocked(prisma.lead.findFirst).mockResolvedValue({
      id: "lead-1",
      id_funcionario: "origem-1",
      id_empresa: "empresa-1",
    } as never);
    vi.mocked(prisma.funcionario.findFirst).mockResolvedValue({
      id: "destino-1",
      id_pdv: "pdv-1",
      nome: "Destino",
    } as never);
    vi.mocked(prisma.transferenciaLead.findFirst).mockResolvedValue({
      id: "transferencia-existente",
      status: "PENDENTE",
    } as never);

    const resposta = await POST(
      requisicao("POST", { id_funcionario_destino: "destino-1" }),
      contexto,
    );

    expect(resposta.status).toBe(409);
    expect(prisma.transferenciaLead.create).not.toHaveBeenCalled();
  });

  it("retorna 403 quando quem cria nao e a origem do lead", async () => {
    vi.mocked(prisma.lead.findFirst).mockResolvedValue({
      id: "lead-1",
      id_funcionario: "outro-1",
      id_empresa: "empresa-1",
    } as never);

    const resposta = await POST(
      requisicao("POST", { id_funcionario_destino: "destino-1" }),
      contexto,
    );

    expect(resposta.status).toBe(403);
    expect(prisma.transferenciaLead.create).not.toHaveBeenCalled();
  });

  it("aceita como destino e atualiza lead e transferencia na mesma transacao", async () => {
    autenticar("COLABORADOR", "destino-1");
    vi.mocked(prisma.transferenciaLead.findFirst).mockResolvedValue({
      id: "transferencia-1",
      id_lead: "lead-1",
      id_funcionario_origem: "origem-1",
      lead: { id: "lead-1", id_funcionario: "origem-1", id_empresa: "empresa-1" },
    } as never);
    vi.mocked(prisma.transferenciaLead.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.lead.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.$transaction).mockImplementation(
      async (callback: unknown) => (callback as (tx: unknown) => Promise<unknown>)(prisma),
    );

    const resposta = await PATCH(requisicao("PATCH", { acao: "ACEITAR" }), contexto);
    const json = await resposta.json();

    expect(resposta.status).toBe(200);
    expect(json.mensagem).toBe("Transferencia aceita com sucesso.");
    expect(prisma.$transaction).toHaveBeenCalledOnce();
    expect(prisma.transferenciaLead.findFirst).toHaveBeenCalledTimes(2);
    expect(prisma.transferenciaLead.updateMany).toHaveBeenCalledWith({
      where: { id: "transferencia-1", status: "PENDENTE" },
      data: { status: "ACEITA", respondido_em: new Date("2026-11-26T12:00:00.000Z") },
    });
    expect(prisma.lead.updateMany).toHaveBeenCalledWith({
      where: { id: "lead-1", id_empresa: "empresa-1", id_funcionario: "origem-1" },
      data: { id_funcionario: "destino-1" },
    });
  });

  it("não aceita quando o destinatário mudou de PDV após a leitura inicial", async () => {
    autenticar("COLABORADOR", "destino-1");
    vi.mocked(prisma.transferenciaLead.findFirst)
      .mockResolvedValueOnce({
        id: "transferencia-1",
        id_lead: "lead-1",
        id_funcionario_origem: "origem-1",
        lead: { id: "lead-1", id_funcionario: "origem-1", id_empresa: "empresa-1" },
      } as never)
      .mockResolvedValueOnce(null);
    vi.mocked(prisma.$transaction).mockImplementation(
      async (callback: unknown) => (callback as (tx: unknown) => Promise<unknown>)(prisma),
    );

    const resposta = await PATCH(requisicao("PATCH", { acao: "ACEITAR" }), contexto);

    expect(resposta.status).toBe(404);
    expect(prisma.transferenciaLead.findFirst).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({
        funcionario_destino: {
          id_empresa: "empresa-1", id_pdv: "pdv-1", cargo: "COLABORADOR", ativo: true,
        },
      }),
    }));
    expect(prisma.lead.updateMany).not.toHaveBeenCalled();
    expect(prisma.transferenciaLead.updateMany).not.toHaveBeenCalled();
  });

  it("não aceita quando o lead foi reatribuído após a leitura inicial", async () => {
    autenticar("COLABORADOR", "destino-1");
    vi.mocked(prisma.transferenciaLead.findFirst)
      .mockResolvedValueOnce({
        id: "transferencia-1",
        id_lead: "lead-1",
        id_funcionario_origem: "origem-1",
        lead: { id: "lead-1", id_funcionario: "origem-1", id_empresa: "empresa-1" },
      } as never)
      .mockResolvedValueOnce(null);
    vi.mocked(prisma.$transaction).mockImplementation(
      async (callback: unknown) => (callback as (tx: unknown) => Promise<unknown>)(prisma),
    );

    const resposta = await PATCH(requisicao("PATCH", { acao: "ACEITAR" }), contexto);

    expect(resposta.status).toBe(404);
    expect(prisma.transferenciaLead.findFirst).toHaveBeenNthCalledWith(2, expect.objectContaining({
      where: expect.objectContaining({
        id_funcionario_origem: "origem-1",
        lead: expect.objectContaining({ id_funcionario: "origem-1", id_empresa: "empresa-1" }),
      }),
    }));
    expect(prisma.lead.updateMany).not.toHaveBeenCalled();
    expect(prisma.transferenciaLead.updateMany).not.toHaveBeenCalled();
  });

  it("recusa uma transferencia pendente como destino", async () => {
    autenticar("COLABORADOR", "destino-1");
    vi.mocked(prisma.transferenciaLead.findFirst).mockResolvedValue({
      id: "transferencia-1",
      id_lead: "lead-1",
      lead: { id: "lead-1", id_funcionario: "origem-1", id_empresa: "empresa-1" },
    } as never);
    vi.mocked(prisma.transferenciaLead.updateMany).mockResolvedValue({ count: 1 } as never);
    vi.mocked(prisma.$transaction).mockImplementation(
      async (callback: unknown) => (callback as (tx: unknown) => Promise<unknown>)(prisma),
    );

    const resposta = await PATCH(requisicao("PATCH", { acao: "RECUSAR" }), contexto);
    const json = await resposta.json();

    expect(resposta.status).toBe(200);
    expect(json.mensagem).toBe("Transferencia recusada.");
    expect(prisma.transferenciaLead.updateMany).toHaveBeenCalledWith({
      where: {
        id: "transferencia-1",
        id_lead: "lead-1",
        id_funcionario_destino: "destino-1",
        status: "PENDENTE",
      },
      data: { status: "RECUSADA", respondido_em: new Date("2026-11-26T12:00:00.000Z") },
    });
    expect(prisma.$transaction).toHaveBeenCalledOnce();
  });

  it("não consome na recusa uma transferência que deixou de estar pendente", async () => {
    autenticar("COLABORADOR", "destino-1");
    vi.mocked(prisma.transferenciaLead.findFirst).mockResolvedValue({
      id: "transferencia-1",
      id_lead: "lead-1",
      lead: { id: "lead-1", id_funcionario: "origem-1", id_empresa: "empresa-1" },
    } as never);
    vi.mocked(prisma.transferenciaLead.updateMany).mockResolvedValue({ count: 0 } as never);
    vi.mocked(prisma.$transaction).mockImplementation(
      async (callback: unknown) => (callback as (tx: unknown) => Promise<unknown>)(prisma),
    );

    const resposta = await PATCH(requisicao("PATCH", { acao: "RECUSAR" }), contexto);

    expect(resposta.status).toBe(404);
    expect(prisma.transferenciaLead.update).not.toHaveBeenCalled();
    expect(prisma.lead.updateMany).not.toHaveBeenCalled();
  });

  it("retorna 404 ao responder sem ser o destino", async () => {
    autenticar("COLABORADOR", "outro-1");
    vi.mocked(prisma.transferenciaLead.findFirst).mockResolvedValue(null);

    const resposta = await PATCH(requisicao("PATCH", { acao: "ACEITAR" }), contexto);

    expect(resposta.status).toBe(404);
    expect(prisma.transferenciaLead.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id_funcionario_destino: "outro-1", status: "PENDENTE" }),
    }));
    expect(prisma.transferenciaLead.updateMany).not.toHaveBeenCalled();
  });

  it("não aceita transferência vinculada a lead de outro tenant", async () => {
    autenticar("COLABORADOR", "destino-1");
    vi.mocked(prisma.transferenciaLead.findFirst).mockResolvedValue({
      id: "transferencia-1",
      id_lead: "lead-1",
      lead: { id: "lead-1", id_funcionario: "origem-1", id_empresa: "empresa-2" },
    } as never);

    const resposta = await PATCH(requisicao("PATCH", { acao: "ACEITAR" }), contexto);

    expect(resposta.status).toBe(404);
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.lead.updateMany).not.toHaveBeenCalled();
  });

  it("cancela uma transferencia pendente como origem", async () => {
    vi.mocked(prisma.transferenciaLead.findFirst).mockResolvedValue({
      id: "transferencia-1",
      id_lead: "lead-1",
    } as never);

    const resposta = await DELETE(requisicao("DELETE"), contexto);
    const json = await resposta.json();

    expect(resposta.status).toBe(200);
    expect(json.mensagem).toBe("Transferencia cancelada.");
    expect(prisma.transferenciaLead.findFirst).toHaveBeenCalledWith({
      where: {
        id_lead: "lead-1",
        id_funcionario_origem: "origem-1",
        status: "PENDENTE",
      },
    });
    expect(prisma.transferenciaLead.update).toHaveBeenCalledWith({
      where: { id: "transferencia-1" },
      data: { status: "RECUSADA", respondido_em: new Date("2026-11-26T12:00:00.000Z") },
    });
  });

  it("retorna 404 ao cancelar sem ser a origem", async () => {
    autenticar("COLABORADOR", "outro-1");
    vi.mocked(prisma.transferenciaLead.findFirst).mockResolvedValue(null);

    const resposta = await DELETE(requisicao("DELETE"), contexto);

    expect(resposta.status).toBe(404);
    expect(prisma.transferenciaLead.findFirst).toHaveBeenCalledWith({
      where: {
        id_lead: "lead-1",
        id_funcionario_origem: "outro-1",
        status: "PENDENTE",
      },
    });
    expect(prisma.transferenciaLead.update).not.toHaveBeenCalled();
  });
});
