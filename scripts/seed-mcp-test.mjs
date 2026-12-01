#!/usr/bin/env node

// Uso (somente staging):
//   CRM_ENV=staging MCP_TEST_SEED=true \
//   DATABASE_URL=file:/caminho/absoluto/staging.db \
//   MCP_TEST_PASSWORD='senha-forte-de-teste' node scripts/seed-mcp-test.mjs
// O script não apaga dados e preserva ChaveApi/Agente existentes. Reexecutá-lo
// atualiza apenas os IDs e e-mails reservados abaixo. A senha nunca é impressa.
// GERENTE_SEM_PDV deve ser testado com contexto/token mockado: o schema atual
// exige Funcionario.id_pdv (FK NOT NULL), portanto esse usuário não é semeado.

import path from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const BANCO_PRODUCAO = "/var/www/crmconsorcio/prisma/dev.db";
const EMAILS = {
  empresaA: "conta-empresa-a@mcp-teste.invalid",
  empresaB: "conta-empresa-b@mcp-teste.invalid",
  admin: "funcionario-admin-a@mcp-teste.invalid",
  gerente: "gerente-a1@mcp-teste.invalid",
  colaborador: "colaborador-a1@mcp-teste.invalid",
  inativo: "funcionario-inativo-a@mcp-teste.invalid",
  colaboradorB: "colaborador-b1@mcp-teste.invalid",
};

const ESTAGIOS = [
  ["Indefinido", "ABERTO"],
  ["Em Atendimento", "ABERTO"],
  ["Proposta", "ABERTO"],
  ["Pré Aprovação", "ABERTO"],
  ["Fechado", "GANHO"],
  ["Pós Vendas", "GANHO"],
  ["Perdido", "PERDIDO"],
];

export function validarConfiguracao(env = process.env) {
  if (env.CRM_ENV !== "staging") throw new Error('Recusado: CRM_ENV deve ser exatamente "staging".');
  if (env.MCP_TEST_SEED !== "true") throw new Error('Recusado: MCP_TEST_SEED deve ser "true".');
  if (!env.DATABASE_URL?.startsWith("file:")) {
    throw new Error('Recusado: DATABASE_URL deve usar SQLite com prefixo "file:".');
  }

  if (!env.DATABASE_URL.slice("file:".length).startsWith("/")) {
    throw new Error("Recusado: DATABASE_URL deve conter caminho SQLite absoluto.");
  }

  let banco;
  try {
    banco = fileURLToPath(env.DATABASE_URL);
  } catch {
    throw new Error("Recusado: DATABASE_URL SQLite inválida.");
  }
  if (!path.isAbsolute(banco)) throw new Error("Recusado: DATABASE_URL deve conter caminho SQLite absoluto.");
  if (path.resolve(banco) === BANCO_PRODUCAO) throw new Error("Recusado: o banco padrão de produção não pode ser semeado.");

  const senha = env.MCP_TEST_PASSWORD ?? "";
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(senha)).length;
  if (senha.length < 16 || classes < 3) {
    throw new Error("Recusado: MCP_TEST_PASSWORD deve ter 16+ caracteres e ao menos 3 classes (maiúsculas, minúsculas, dígitos e símbolos).");
  }
  return banco;
}

async function validarEmailReservado(tx, model, id, email) {
  const [porId, porEmail] = await Promise.all([
    tx[model].findUnique({ where: { id }, select: { id: true, email: true } }),
    tx[model].findUnique({ where: { email }, select: { id: true } }),
  ]);
  if ((porId && porId.email !== email) || (porEmail && porEmail.id !== id)) {
    throw new Error(`Recusado: ID/e-mail de teste conflita com outro registro (${email}).`);
  }
}

async function upsertFuncionario(tx, dados) {
  await validarEmailReservado(tx, "funcionario", dados.id, dados.email);
  await tx.funcionario.upsert({ where: { id: dados.id }, create: dados, update: dados });
}

export async function executarSeed(prisma, senha) {
  const senhaHash = await bcrypt.hash(senha, 12);
  await prisma.$transaction(async (tx) => {
    for (const [id, nome, email] of [
      ["empresa-teste-a", "Empresa MCP Teste A", EMAILS.empresaA],
      ["empresa-teste-b", "Empresa MCP Teste B", EMAILS.empresaB],
    ]) {
      await validarEmailReservado(tx, "empresa", id, email);
      await tx.empresa.upsert({
        where: { id },
        create: { id, nome, email, senha_hash: senhaHash },
        update: { nome, email, senha_hash: senhaHash },
      });
    }

    for (const [id, id_empresa, nome] of [
      ["pdv-teste-a1", "empresa-teste-a", "PDV MCP A1"],
      ["pdv-teste-a2", "empresa-teste-a", "PDV MCP A2"],
      ["pdv-teste-b1", "empresa-teste-b", "PDV MCP B1"],
    ]) {
      const atual = await tx.pdv.findUnique({ where: { id }, select: { id_empresa: true } });
      if (atual && atual.id_empresa !== id_empresa) throw new Error(`Recusado: PDV de teste pertence a outro tenant (${id}).`);
      await tx.pdv.upsert({ where: { id }, create: { id, id_empresa, nome }, update: { id_empresa, nome } });
    }

    for (const sufixo of ["a", "b"]) {
      for (const [indice, [nome, tipo]] of ESTAGIOS.entries()) {
        const id = `estagio-teste-${sufixo}-${indice + 1}`;
        const id_empresa = `empresa-teste-${sufixo}`;
        const ordem = indice + 1;
        const conflito = await tx.estagioFunil.findFirst({
          where: { id_empresa, ordem, NOT: { id } }, select: { id: true },
        });
        if (conflito) throw new Error(`Recusado: ordem de estágio de teste já usada por outro registro (${id_empresa}/${ordem}).`);
        await tx.estagioFunil.upsert({
          where: { id }, create: { id, id_empresa, nome, ordem, tipo }, update: { id_empresa, nome, ordem, tipo },
        });
      }
    }

    for (const dados of [
      { id: "funcionario-admin-a", id_empresa: "empresa-teste-a", id_pdv: "pdv-teste-a1", nome: "Admin MCP A", email: EMAILS.admin, cargo: "ADMINISTRADOR", ativo: true, inativado_em: null },
      { id: "gerente-a1", id_empresa: "empresa-teste-a", id_pdv: "pdv-teste-a1", nome: "Gerente MCP A1", email: EMAILS.gerente, cargo: "GERENTE", ativo: true, inativado_em: null },
      { id: "colaborador-a1", id_empresa: "empresa-teste-a", id_pdv: "pdv-teste-a1", nome: "Colaborador MCP A1", email: EMAILS.colaborador, cargo: "COLABORADOR", ativo: true, inativado_em: null },
      { id: "funcionario-inativo-a", id_empresa: "empresa-teste-a", id_pdv: "pdv-teste-a2", nome: "Colaborador MCP inativo", email: EMAILS.inativo, cargo: "COLABORADOR", ativo: false, inativado_em: new Date("2026-01-01T00:00:00.000Z") },
      { id: "colaborador-b1", id_empresa: "empresa-teste-b", id_pdv: "pdv-teste-b1", nome: "Colaborador MCP B1", email: EMAILS.colaboradorB, cargo: "COLABORADOR", ativo: true, inativado_em: null },
    ]) {
      await upsertFuncionario(tx, { ...dados, senha_hash: senhaHash });
    }

    for (const dados of [
      { id: "lead-teste-a1", id_empresa: "empresa-teste-a", id_funcionario: "colaborador-a1", id_estagio: "estagio-teste-a-1", nome: "Lead MCP A1", telefone: "+550000000001", valor_consorcio: 100000, origem: "MANUAL" },
      { id: "lead-teste-a2", id_empresa: "empresa-teste-a", id_funcionario: "gerente-a1", id_estagio: "estagio-teste-a-3", nome: "Lead MCP A2", telefone: "+550000000002", valor_consorcio: 150000, origem: "MANUAL", observacoes: "Lead de integração MCP." },
      { id: "lead-teste-a3", id_empresa: "empresa-teste-a", id_funcionario: "colaborador-a1", id_estagio: "estagio-teste-a-5", nome: "Lead MCP A3", telefone: "+550000000003", valor_consorcio: 200000, origem: "MANUAL" },
      { id: "lead-teste-b1", id_empresa: "empresa-teste-b", id_funcionario: "colaborador-b1", id_estagio: "estagio-teste-b-1", nome: "Lead MCP B1", telefone: "+550000000011", valor_consorcio: 120000, origem: "MANUAL" },
    ]) {
      const atual = await tx.lead.findUnique({ where: { id: dados.id }, select: { id_empresa: true } });
      if (atual && atual.id_empresa !== dados.id_empresa) throw new Error(`Recusado: lead de teste pertence a outro tenant (${dados.id}).`);
      await tx.lead.upsert({ where: { id: dados.id }, create: dados, update: dados });
    }
  });

  return {
    empresas: 2,
    pdvs: 3,
    funcionarios: 5,
    estagios: 14,
    leads: 4,
    gerente_sem_pdv: "não semeado; use contexto/token mockado (Funcionario.id_pdv é obrigatório)",
  };
}

async function main() {
  validarConfiguracao();
  const prisma = new PrismaClient();
  try {
    const resultado = await executarSeed(prisma, process.env.MCP_TEST_PASSWORD);
    console.log("Seed MCP concluído:", resultado);
  } finally {
    await prisma.$disconnect();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((erro) => {
    console.error("Falha no seed MCP:", erro instanceof Error ? erro.message : String(erro));
    process.exitCode = 1;
  });
}
