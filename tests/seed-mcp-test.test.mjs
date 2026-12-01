import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

import { executarSeed, validarConfiguracao } from "../scripts/seed-mcp-test.mjs";

const SENHA = "MCP-teste-seguro-2026!";
const ENV_VALIDO = {
  CRM_ENV: "staging",
  MCP_TEST_SEED: "true",
  DATABASE_URL: "file:/tmp/mcp-staging-test.db",
  MCP_TEST_PASSWORD: SENHA,
};

test("seed MCP exige staging, opt-in, SQLite absoluto fora de produção e senha forte", () => {
  assert.equal(validarConfiguracao(ENV_VALIDO), "/tmp/mcp-staging-test.db");
  for (const env of [
    { ...ENV_VALIDO, CRM_ENV: "production" },
    { ...ENV_VALIDO, MCP_TEST_SEED: "false" },
    { ...ENV_VALIDO, DATABASE_URL: "postgresql://localhost/crm" },
    { ...ENV_VALIDO, DATABASE_URL: "file:relativo.db" },
    { ...ENV_VALIDO, DATABASE_URL: "file:/var/www/crmconsorcio/prisma/dev.db" },
    { ...ENV_VALIDO, MCP_TEST_PASSWORD: "123456" },
  ]) {
    assert.throws(() => validarConfiguracao(env), /Recusado:/);
  }
});

test("seed MCP é idempotente e preserva outro tenant, agentes e chaves", async (t) => {
  const diretorio = await fs.promises.mkdtemp(path.join(os.tmpdir(), "crm-mcp-seed-test-"));
  const databaseUrl = `file:${path.join(diretorio, "staging.db")}`;
  t.after(() => fs.promises.rm(diretorio, { recursive: true, force: true }));
  execFileSync(path.resolve("node_modules/.bin/prisma"), ["db", "push", "--skip-generate"], {
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });

  const prisma = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  t.after(() => prisma.$disconnect());
  const esperado = {
    empresas: 2,
    pdvs: 3,
    funcionarios: 5,
    estagios: 14,
    leads: 4,
    gerente_sem_pdv: "não semeado; use contexto/token mockado (Funcionario.id_pdv é obrigatório)",
  };
  assert.deepEqual(await executarSeed(prisma, SENHA), esperado);

  await prisma.empresa.create({
    data: {
      id: "empresa-intocada",
      nome: "Outro tenant",
      email: "intocado@example.invalid",
      senha_hash: "hash-intocado",
    },
  });
  await prisma.$executeRaw`
    INSERT INTO "Agente" ("id", "id_empresa", "id_criador", "tipo_criador", "nome", "instrucoes", "tools_json")
    VALUES ("agente-intocado", "empresa-teste-a", "empresa-teste-a", "CONTA_EMPRESA", "Agente preservado", "Não apagar", "[]")`;
  await prisma.$executeRaw`
    INSERT INTO "ChaveApi" ("id", "id_empresa", "id_titular", "tipo_titular", "prefixo", "hash_segredo", "nome")
    VALUES ("chave-intocada", "empresa-teste-a", "empresa-teste-a", "CONTA_EMPRESA", "mcp_intocado", "hash-chave-intocada", "Chave preservada")`;

  assert.deepEqual(await executarSeed(prisma, SENHA), esperado);
  assert.equal(await prisma.empresa.count(), 3);
  assert.equal(await prisma.pdv.count(), 3);
  assert.equal(await prisma.funcionario.count(), 5);
  assert.equal(await prisma.estagioFunil.count(), 14);
  assert.equal(await prisma.lead.count(), 4);
  assert.equal(Number((await prisma.$queryRaw`SELECT count(*) AS total FROM "Agente"`)[0].total), 1);
  assert.equal(Number((await prisma.$queryRaw`SELECT count(*) AS total FROM "ChaveApi"`)[0].total), 1);

  const inativo = await prisma.funcionario.findUniqueOrThrow({ where: { id: "funcionario-inativo-a" } });
  assert.equal(inativo.ativo, false);
  assert.equal(inativo.id_pdv, "pdv-teste-a2");
  assert.equal(await prisma.funcionario.findUnique({ where: { id: "gerente-sem-pdv-a" } }), null);
  assert.equal(await bcrypt.compare(SENHA, inativo.senha_hash), true);
  assert.deepEqual(
    (await prisma.lead.findMany({ select: { id: true, id_empresa: true, id_funcionario: true, id_estagio: true }, orderBy: { id: "asc" } })),
    [
      { id: "lead-teste-a1", id_empresa: "empresa-teste-a", id_funcionario: "colaborador-a1", id_estagio: "estagio-teste-a-1" },
      { id: "lead-teste-a2", id_empresa: "empresa-teste-a", id_funcionario: "gerente-a1", id_estagio: "estagio-teste-a-3" },
      { id: "lead-teste-a3", id_empresa: "empresa-teste-a", id_funcionario: "colaborador-a1", id_estagio: "estagio-teste-a-5" },
      { id: "lead-teste-b1", id_empresa: "empresa-teste-b", id_funcionario: "colaborador-b1", id_estagio: "estagio-teste-b-1" },
    ],
  );
});
