#!/usr/bin/env node

// Uso (somente após o build de staging):
//   set -a; . /etc/crmconsorcio/staging-test.env; set +a
//   node tests/mcp-acceptance.mjs
// Nenhum segredo ou payload é impresso.

import { randomUUID } from "node:crypto";

const BASE_URL = "http://127.0.0.1:3334";
const EMAIL_A = "conta-empresa-a@mcp-teste.invalid";
const EMAIL_B = "conta-empresa-b@mcp-teste.invalid";
const LEAD_A = "lead-teste-a2";
const LEAD_B = "lead-teste-b1";
const runId = randomUUID();
const password = process.env.MCP_TEST_PASSWORD;
const credenciais = [];
let etapaAtual = "configuração";
let rpcId = 0;

function exigir(condicao) {
  if (!condicao) throw new Error("aceite");
}

function etapa(nome) {
  etapaAtual = nome;
  console.log(`[....] ${nome}`);
}

function concluida() {
  console.log(`[ OK ] ${etapaAtual}`);
}

async function api(path, { cookie, method = "GET", body, status = 200 } = {}) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const dados = await response.json().catch(() => null);
  if (response.status !== status || !dados || typeof dados !== "object") {
    throw new Error(`${method} ${path}: HTTP ${response.status}, esperado ${status}`);
  }
  return { dados, response };
}

async function login(email) {
  const { dados, response } = await api("/api/autenticacao/login", {
    method: "POST",
    body: { email, senha: password },
  });
  exigir(dados.ok === true && dados.perfil === "EMPRESA");
  const cookie = response.headers.get("set-cookie")?.split(";", 1)[0];
  exigir(cookie?.startsWith("crm_consorcio_sessao="));
  return cookie;
}

async function provisionar(email, rotulo) {
  const cookie = await login(email);
  const { dados: criado } = await api("/api/agentes", {
    cookie,
    method: "POST",
    status: 201,
    body: {
      nome: `Aceite MCP ${rotulo} ${runId.slice(0, 12)}`,
      descricao: "Agente temporário do aceite real de staging.",
      instrucoes: "Use somente as tools publicadas e nunca acesse WhatsApp.",
      tools: [
        { nome: "crm_leads_list", versao: 1 },
        { nome: "crm_lead_get", versao: 1 },
        { nome: "crm_lead_update", versao: 1 },
      ],
      autonomia: {
        read: "AUTONOMA",
        write: "APROVAR",
        sensitive: "APROVAR",
        destructive: "APROVAR",
        financial_write: "APROVAR",
      },
      modo: "SELECAO",
      visibilidade: "PESSOAL",
    },
  });
  const agenteId = criado.agente?.id;
  exigir(typeof agenteId === "string");

  const { dados: publicado } = await api(`/api/agentes/${encodeURIComponent(agenteId)}/publicar`, {
    cookie,
    method: "POST",
    body: {},
  });
  exigir(publicado.agente?.estado === "PUBLICADO" && publicado.versao === 1);

  const { dados: material } = await api("/api/chaves-api", {
    cookie,
    method: "POST",
    status: 201,
    body: { nome: `Aceite ${rotulo} ${runId}`, agente_padrao_id: agenteId },
  });
  const chaveId = material.chave?.id;
  const segredo = material.segredo;
  exigir(typeof chaveId === "string" && typeof segredo === "string");
  const credencial = { cookie, chaveId, revogada: false };
  credenciais.push(credencial);
  return { cookie, agenteId, segredo, credencial };
}

async function mcp(credencial, method, params = {}, status = 200) {
  const response = await fetch(`${BASE_URL}/api/mcp`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${credencial.segredo}`,
      "X-MCP-Agent-ID": credencial.agenteId,
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  const dados = await response.json().catch(() => null);
  if (response.status !== status || !dados || typeof dados !== "object") {
    throw new Error(`MCP ${method}: HTTP ${response.status}, esperado ${status}; ${dados?.erro ?? dados?.error?.message ?? "sem detalhe"}`);
  }
  if (status === 200 && (dados.jsonrpc !== "2.0" || dados.id !== rpcId || dados.error || !dados.result)) {
    throw new Error(`MCP ${method}: envelope inválido; ${dados?.error?.message ?? "result ausente"}`);
  }
  return dados;
}

async function chamarTool(credencial, name, args) {
  const envelope = await mcp(credencial, "tools/call", { name, arguments: args });
  const resultado = envelope.result;
  const texto = resultado.content?.[0]?.text;
  exigir(Array.isArray(resultado.content) && typeof texto === "string");
  let dados;
  try {
    dados = JSON.parse(texto);
  } catch {
    throw new Error("aceite");
  }
  return { resultado, dados };
}

async function leadViaApi(cookie, id) {
  const { dados } = await api("/api/leads", { cookie });
  exigir(Array.isArray(dados.leads));
  return dados.leads.find((lead) => lead.id === id);
}

async function revogar(credencial) {
  if (credencial.revogada) return;
  await api(`/api/chaves-api/${encodeURIComponent(credencial.chaveId)}`, {
    cookie: credencial.cookie,
    method: "DELETE",
  });
  credencial.revogada = true;
}

async function main() {
  etapa("configuração do aceite");
  exigir(typeof password === "string" && password.length > 0);
  concluida();

  etapa("login, criação/publicação do agente e API key da empresa A");
  const a = await provisionar(EMAIL_A, "A");
  concluida();

  etapa("login, criação/publicação do agente e API key da empresa B");
  const b = await provisionar(EMAIL_B, "B");
  concluida();

  etapa("initialize MCP");
  const inicializado = await mcp(a, "initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "crm-mcp-acceptance", version: "1.0.0" },
  });
  exigir(inicializado.result.serverInfo?.name === "crm-consorcio");
  exigir(inicializado.result.capabilities?.tools && inicializado.result.capabilities?.prompts && inicializado.result.capabilities?.resources);
  concluida();

  etapa("prompts e resources do agente");
  const prompts = await mcp(a, "prompts/list");
  exigir(prompts.result.prompts?.some((item) => item.name === `agente:${a.agenteId}`));
  const prompt = await mcp(a, "prompts/get", { name: `agente:${a.agenteId}`, arguments: {} });
  exigir(prompt.result.messages?.[0]?.content?.text.includes("crm_leads_list"));
  const resources = await mcp(a, "resources/list");
  const uri = `crm://agentes/${a.agenteId}`;
  exigir(resources.result.resources?.some((item) => item.uri === uri));
  const resource = await mcp(a, "resources/read", { uri });
  const conteudo = JSON.parse(resource.result.contents?.[0]?.text ?? "null");
  exigir(conteudo?.id === a.agenteId && conteudo.versaoId === a.agenteId ? false : conteudo?.id === a.agenteId && Boolean(conteudo.versaoId));
  concluida();

  etapa("tools/list e ausência de WhatsApp");
  const tools = await mcp(a, "tools/list");
  const nomes = tools.result.tools?.map((tool) => tool.name) ?? [];
  exigir(["crm_leads_list", "crm_lead_get", "crm_lead_update"].every((nome) => nomes.includes(nome)));
  exigir(nomes.every((nome) => !nome.toLowerCase().includes("whatsapp")));
  const whatsapp = await chamarTool(a, "crm_whatsapp_send", {});
  exigir(whatsapp.resultado.isError === true && whatsapp.dados.codigo === "NAO_ENCONTRADO");
  concluida();

  etapa("crm_leads_list e isolamento do tenant A");
  const listaA = await chamarTool(a, "crm_leads_list", {});
  exigir(!listaA.resultado.isError && Array.isArray(listaA.dados.leads));
  const leadInicial = listaA.dados.leads.find((lead) => lead.id === LEAD_A);
  exigir(leadInicial && !listaA.dados.leads.some((lead) => lead.id === LEAD_B));
  exigir(listaA.dados.leads.every((lead) => lead.id_empresa === "empresa-teste-a"));
  concluida();

  etapa("dry-run de escrita via API sem efeitos");
  const marcadorDryRun = `Dry-run aceite MCP ${runId}`;
  const { dados: dryRun } = await api(`/api/agentes/${encodeURIComponent(a.agenteId)}/teste`, {
    cookie: a.cookie,
    method: "POST",
    body: {
      tool: "crm_lead_update",
      argumentos: { id: LEAD_A, observacoes: marcadorDryRun },
      dry_run: true,
    },
  });
  exigir(dryRun.teste?.dry_run === true && dryRun.teste.resultado === "SUCESSO");
  const leadDepoisDryRun = await leadViaApi(a.cookie, LEAD_A);
  exigir(leadDepoisDryRun?.observacoes === leadInicial.observacoes);
  concluida();

  etapa("write seguro com solicitação e aprovação");
  const marcadorReal = `Aceite MCP real ${runId}`;
  const chaveIdempotencia = randomUUID();
  const argumentos = { id: LEAD_A, observacoes: marcadorReal, chave_idempotencia: chaveIdempotencia };
  const solicitacao = await chamarTool(a, "crm_lead_update", argumentos);
  exigir(solicitacao.resultado.isError === true && solicitacao.dados.codigo === "APROVACAO_NECESSARIA");
  const aprovacaoId = solicitacao.dados.detalhes?.solicitacao_id;
  exigir(typeof aprovacaoId === "string");
  exigir((await leadViaApi(a.cookie, LEAD_A))?.observacoes === leadInicial.observacoes);
  const { dados: aprovacao } = await api(`/api/mcp/aprovacoes/${encodeURIComponent(aprovacaoId)}`, {
    cookie: a.cookie,
    method: "POST",
    body: { acao: "APROVAR" },
  });
  exigir(aprovacao.status === "APROVADA");
  const escrita = await chamarTool(a, "crm_lead_update", { ...argumentos, aprovacao_id: aprovacaoId });
  exigir(!escrita.resultado.isError && escrita.dados.lead?.observacoes === marcadorReal);
  concluida();

  etapa("replay idempotente sem novo efeito");
  const replay = await chamarTool(a, "crm_lead_update", { ...argumentos, aprovacao_id: aprovacaoId });
  exigir(!replay.resultado.isError && JSON.stringify(replay.dados) === JSON.stringify(escrita.dados));
  const leadFinal = await leadViaApi(a.cookie, LEAD_A);
  exigir(leadFinal?.observacoes === marcadorReal && leadFinal.atualizado_em === escrita.dados.lead.atualizado_em);
  concluida();

  etapa("isolamento de leads, prompts e resources do tenant B");
  const listaB = await chamarTool(b, "crm_leads_list", {});
  exigir(!listaB.resultado.isError && listaB.dados.leads?.some((lead) => lead.id === LEAD_B));
  exigir(listaB.dados.leads.every((lead) => lead.id_empresa === "empresa-teste-b" && lead.id !== LEAD_A));
  const cruzado = await chamarTool(b, "crm_lead_get", { id: LEAD_A });
  exigir(cruzado.resultado.isError === true && cruzado.dados.codigo === "NAO_ENCONTRADO");
  const promptsB = await mcp(b, "prompts/list");
  exigir(!promptsB.result.prompts?.some((item) => item.name === `agente:${a.agenteId}`));
  const resourcesB = await mcp(b, "resources/list");
  exigir(!resourcesB.result.resources?.some((item) => item.uri === `crm://agentes/${a.agenteId}`));
  concluida();

  etapa("revogação das keys e bloqueio 401");
  await revogar(a.credencial);
  await revogar(b.credencial);
  await mcp(a, "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "revoked", version: "1" } }, 401);
  await mcp(b, "initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "revoked", version: "1" } }, 401);
  concluida();

  console.log("[ OK ] Aceite MCP concluído");
}

main().catch((erro) => {
  console.error(`[FALHA] ${etapaAtual}: ${erro instanceof Error ? erro.message : "aceite"}`);
  process.exitCode = 1;
}).finally(async () => {
  for (const credencial of credenciais) {
    try {
      await revogar(credencial);
    } catch {
      // A falha original e os status já impressos são preservados.
    }
  }
});
