"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Check, CheckCircle2, Copy, Globe, KeyRound, Loader2, Terminal, Wrench, X } from "lucide-react";
import { InlineStatusAlert } from "@/components/shared/inline-status-alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useToast } from "@/components/ui/toast";
import { testarConexaoMcp, type ResultadoTesteConexaoMcp } from "../api";
import { gerarConfiguracaoCliente, gerarEndpointMcp, type ClienteMcp } from "../configuracao-clientes";
import type { UseAgentesModuleReturn } from "../hooks/use-agentes-module";
import type { StatusMcp } from "../types";

type EtapaWizard = "cliente" | "credencial" | "configuracao";

const CLIENTES: Array<{ id: ClienteMcp; nome: string; icone: ReactNode; descricao: string }> = [
  { id: "claude-code", nome: "Claude Code", icone: <Terminal className="h-5 w-5" />, descricao: "Configure pelo comando oficial do Claude Code." },
  { id: "cursor", nome: "Cursor", icone: <Wrench className="h-5 w-5" />, descricao: "Gere o bloco para .cursor/mcp.json." },
  { id: "generico", nome: "Outro cliente MCP", icone: <Globe className="h-5 w-5" />, descricao: "Endpoint, Bearer e Streamable HTTP." },
];

const ETAPAS: Array<{ id: EtapaWizard; nome: string }> = [
  { id: "cliente", nome: "Aplicativo" },
  { id: "credencial", nome: "Perfil e chave" },
  { id: "configuracao", nome: "Configuração" },
];

function alertaModo(status: StatusMcp) {
  if (!status.enabled) return { variant: "error" as const, message: "A integração MCP está desativada neste ambiente. Você pode revisar o guia, mas não criar nem testar uma conexão." };
  const mensagens = {
    shadow: "Modo simulação: a conexão e a listagem de ações podem ser testadas, mas nenhuma ação altera dados.",
    read: "Modo somente leitura: o agente pode consultar dados; escritas ficam bloqueadas.",
    approved_write: "Leituras disponíveis; escritas podem exigir aprovação humana.",
    full_write: "Escritas seguem suas permissões e as aprovações obrigatórias do CRM.",
  };
  return { variant: status.mode === "approved_write" || status.mode === "full_write" ? "warning" as const : "info" as const, message: mensagens[status.mode] };
}

function mensagemFalhaTeste(resultado: ResultadoTesteConexaoMcp) {
  const mensagens: Record<string, string> = {
    HTTP_401: "Chave inválida ou expirada. Rotacione a conexão e atualize o aplicativo.",
    HTTP_403: "Acesso negado. Revise o perfil do agente e suas permissões atuais.",
    HTTP_404: "A sessão MCP não foi encontrada ou expirou. Reconecte o aplicativo e teste novamente.",
    HTTP_5XX: "O servidor não respondeu corretamente. Tente novamente e use o correlation ID no suporte.",
    REDE: "Falha de rede. Verifique sua conexão e tente novamente.",
    ENDPOINT_INDEFINIDO: "Não foi possível determinar o endpoint deste ambiente.",
    MCP_DISABLED: "A integração MCP está desativada neste ambiente.",
    SESSAO_SEM_ID: "O servidor não criou uma sessão MCP válida. Use o correlation ID no suporte.",
    INIT_INVALIDO: "O servidor respondeu ao initialize com um erro de protocolo. Use o correlation ID no suporte.",
    RPC_ERROR: "O servidor rejeitou a chamada MCP. Revise o perfil e tente novamente.",
  };
  return mensagens[resultado.codigo ?? ""] ?? resultado.erro ?? "Não foi possível testar a conexão.";
}

export function ConexaoMcp({ vm, onFechar }: { vm: UseAgentesModuleReturn; onFechar: () => void }) {
  const { addToast } = useToast();
  const setSegredo = vm.setSegredo;
  const router = useRouter();
  const searchParams = useSearchParams();
  const [etapa, setEtapa] = useState<EtapaWizard>("cliente");
  const [cliente, setCliente] = useState<ClienteMcp>("claude-code");
  const [agenteId, setAgenteId] = useState("");
  const [nome, setNome] = useState("");
  const [expiraEm, setExpiraEm] = useState("");
  const [endpoint, setEndpoint] = useState("");
  const [preparandoPerfil, setPreparandoPerfil] = useState(false);
  const [copiadoSegredo, setCopiadoSegredo] = useState(false);
  const [copiadoConfig, setCopiadoConfig] = useState(false);
  const [confirmarSaida, setConfirmarSaida] = useState(false);
  const [testando, setTestando] = useState(false);
  const [resultado, setResultado] = useState<ResultadoTesteConexaoMcp | null>(null);

  const agentesPublicados = useMemo(() => vm.agentes.filter((agente) => agente.estado === "PUBLICADO"), [vm.agentes]);
  const clienteSelecionado = CLIENTES.find((item) => item.id === cliente);
  const alerta = alertaModo(vm.statusMcp);
  const configuracao = useMemo(
    () => cliente && endpoint ? gerarConfiguracaoCliente(cliente, { endpoint }) : null,
    [cliente, endpoint],
  );

  useEffect(() => {
    setEndpoint(gerarEndpointMcp(window.location.origin));
  }, []);

  useEffect(() => () => setSegredo(null), [setSegredo]);

  useEffect(() => {
    const param = searchParams.get("cliente");
    if (CLIENTES.some((item) => item.id === param)) setCliente(param as ClienteMcp);
  }, [searchParams]);

  useEffect(() => {
    if (!agenteId && agentesPublicados[0]) setAgenteId(agentesPublicados[0].id);
  }, [agenteId, agentesPublicados]);

  useEffect(() => {
    if (!vm.segredo) return;
    setAgenteId(vm.segredo.chave.agente_padrao_id ?? "");
    setNome(vm.segredo.chave.nome);
    setEtapa("configuracao");
    setCopiadoSegredo(false);
    setCopiadoConfig(false);
    setConfirmarSaida(false);
    setResultado(null);
  }, [vm.segredo]);

  function selecionarCliente(valor: ClienteMcp) {
    setCliente(valor);
    const params = new URLSearchParams(searchParams.toString());
    params.set("cliente", valor);
    router.replace(`/agentes?${params.toString()}`, { scroll: false });
  }

  function continuarParaCredencial() {
    if (!clienteSelecionado) return;
    if (!nome) setNome(`${clienteSelecionado.nome} — minha conexão`);
    setEtapa("credencial");
  }

  async function prepararPerfil() {
    setPreparandoPerfil(true);
    const agente = await vm.criarPerfilRecomendado();
    setPreparandoPerfil(false);
    if (agente) setAgenteId(agente.id);
  }

  async function criarChave() {
    if (!cliente || !agenteId || !nome.trim() || !vm.statusMcp.enabled) return;
    await vm.criarChave({
      nome: nome.trim(),
      agente_padrao_id: agenteId,
      expira_em: expiraEm ? new Date(`${expiraEm}T23:59:59.999Z`).toISOString() : null,
    });
  }

  async function copiar(texto: string, tipo: "segredo" | "config", titulo: string) {
    try {
      await navigator.clipboard.writeText(texto);
      if (tipo === "segredo") setCopiadoSegredo(true);
      else setCopiadoConfig(true);
      addToast({ type: "success", title: titulo });
    } catch {
      addToast({ type: "error", title: "Não foi possível copiar", description: "Selecione o conteúdo manualmente." });
    }
  }

  async function executarTeste() {
    if (!vm.segredo || !endpoint || !vm.statusMcp.enabled) return;
    setTestando(true);
    setResultado(null);
    const resposta = await testarConexaoMcp({ endpoint, segredo: vm.segredo.segredo });
    setResultado(resposta);
    setTestando(false);
  }

  function solicitarFechamento() {
    if (vm.segredo && (!copiadoSegredo || !copiadoConfig) && !confirmarSaida) {
      setConfirmarSaida(true);
      return;
    }
    vm.setSegredo(null);
    onFechar();
  }

  return (
    <Card className="border-primary/25 shadow-none" id="conexao-mcp">
      <CardHeader className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <CardTitle>Conectar seu agente</CardTitle>
            <p className="mt-1 text-sm text-foreground-muted">Crie a chave, copie a configuração e faça o primeiro pedido no seu aplicativo.</p>
          </div>
          <Button size="sm" variant="ghost" onClick={solicitarFechamento} aria-label="Fechar guia de conexão"><X className="h-4 w-4" /></Button>
        </div>
        <ol className="grid grid-cols-3 gap-2" aria-label="Etapas da conexão">
          {ETAPAS.map((item, indice) => {
            const atual = ETAPAS.findIndex((etapaAtual) => etapaAtual.id === etapa);
            const concluida = indice < atual;
            return (
              <li key={item.id} className={`flex items-center gap-2 text-xs sm:text-sm ${item.id === etapa ? "font-medium text-foreground" : "text-foreground-muted"}`} aria-current={item.id === etapa ? "step" : undefined}>
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${concluida ? "border-success bg-success/10 text-success" : item.id === etapa ? "border-primary text-primary" : "border-border"}`}>
                  {concluida ? <Check className="h-3.5 w-3.5" /> : indice + 1}
                </span>
                {item.nome}
              </li>
            );
          })}
        </ol>
      </CardHeader>
      <CardContent className="space-y-5">
        <InlineStatusAlert variant={alerta.variant} message={alerta.message} />

        {etapa === "cliente" ? (
          <div className="space-y-4">
            <div>
              <h3 className="font-medium">Qual aplicativo você usa?</h3>
              <p className="text-sm text-foreground-muted">O guia mostrará somente a configuração necessária para ele.</p>
            </div>
            <RadioGroup value={cliente ?? ""} onValueChange={(valor) => selecionarCliente(valor as ClienteMcp)} className="md:grid-cols-3">
              {CLIENTES.map((item) => (
                <RadioGroupItem key={item.id} value={item.id} textoAcessivel={item.nome}>
                  <div className="flex items-center gap-3">
                    <span className="text-info">{item.icone}</span>
                    <div><p className="font-medium">{item.nome}</p><p className="mt-1 text-xs text-foreground-muted">{item.descricao}</p></div>
                  </div>
                </RadioGroupItem>
              ))}
            </RadioGroup>
            <div className="flex justify-end"><Button disabled={!cliente} onClick={continuarParaCredencial}>Continuar</Button></div>
          </div>
        ) : null}

        {etapa === "credencial" ? (
          <div className="space-y-4">
            <div>
              <h3 className="font-medium">Perfil do agente</h3>
              <p className="text-sm text-foreground-muted">O perfil define as instruções e ações permitidas. Suas permissões atuais continuam valendo.</p>
            </div>
            {agentesPublicados.length ? (
              <RadioGroup value={agenteId} onValueChange={setAgenteId}>
                {agentesPublicados.map((agente) => (
                  <RadioGroupItem key={agente.id} value={agente.id} textoAcessivel={`Usar ${agente.nome}`}>
                    <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{agente.nome}</span><Badge size="sm" variant="success">Publicado</Badge></div>
                    <p className="mt-1 text-xs text-foreground-muted">{agente.tools.length} ações permitidas</p>
                  </RadioGroupItem>
                ))}
              </RadioGroup>
            ) : (
              <div className="rounded-xl border border-dashed border-border p-5">
                <h4 className="font-medium">Comece com o perfil Exploração do CRM</h4>
                <p className="mt-1 text-sm text-foreground-muted">Perfil somente leitura para consultar leads, estágios, produtos e indicadores. O CRM criará e publicará esse perfil para você.</p>
                <Button className="mt-4" variant="outline" onClick={() => void prepararPerfil()} disabled={preparandoPerfil || !vm.statusMcp.enabled}>
                  {preparandoPerfil ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Preparar perfil recomendado
                </Button>
              </div>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium" htmlFor="nome-conexao">Nome da conexão
                <Input id="nome-conexao" className="mt-1.5" maxLength={80} value={nome} onChange={(event) => setNome(event.target.value)} />
              </label>
              <label className="block text-sm font-medium" htmlFor="expiracao-conexao">Expiração <span className="font-normal text-foreground-muted">(opcional)</span>
                <Input id="expiracao-conexao" className="mt-1.5" type="date" min={new Date().toISOString().slice(0, 10)} value={expiraEm} onChange={(event) => setExpiraEm(event.target.value)} />
              </label>
            </div>
            <p className="text-xs text-foreground-muted">A chave é pessoal e herda suas permissões a cada requisição. Não a compartilhe.</p>
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
              <Button variant="ghost" onClick={() => setEtapa("cliente")}><ArrowLeft className="mr-2 h-4 w-4" />Voltar</Button>
              <Button disabled={!agenteId || !nome.trim() || !vm.statusMcp.enabled || vm.operacaoChave !== null} loading={vm.operacaoChave === "nova"} onClick={() => void criarChave()}><KeyRound className="mr-2 h-4 w-4" />Criar chave e continuar</Button>
            </div>
          </div>
        ) : null}

        {etapa === "configuracao" && vm.segredo && configuracao ? (
          <div className="space-y-5">
            <div className="rounded-xl border border-warning/30 bg-warning/10 p-4">
              <h3 className="font-medium">Copie a chave agora</h3>
              <p className="mt-1 text-sm text-foreground-muted">Ela não será exibida novamente. Se perdê-la, será necessário rotacionar a conexão.</p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <Input readOnly value={vm.segredo.segredo} onFocus={(event) => event.target.select()} className="font-mono text-xs" aria-label="Chave de conexão completa" />
                <Button variant="outline" onClick={() => void copiar(vm.segredo!.segredo, "segredo", "Chave copiada")}><Copy className="mr-2 h-4 w-4" />Copiar chave</Button>
              </div>
              <span className="mt-2 block min-h-5 text-xs text-success" aria-live="polite">{copiadoSegredo ? <><Check className="mr-1 inline h-3.5 w-3.5" />Chave copiada.</> : null}</span>
            </div>

            <div>
              <h3 className="font-medium">Configure {clienteSelecionado?.nome ?? "seu cliente"}</h3>
              <p className="mt-1 whitespace-pre-line text-sm leading-6 text-foreground-muted">{configuracao.instrucoes}</p>
            </div>
            <div className="space-y-4">
              {configuracao.blocosCopiaveis.map((bloco) => (
                <div key={bloco.rotulo} className="overflow-hidden rounded-xl border border-border">
                  <div className="flex flex-col gap-2 border-b border-border bg-muted/40 p-3 sm:flex-row sm:items-center sm:justify-between">
                    <div><p className="text-sm font-medium">{bloco.rotulo}</p>{bloco.descricao ? <p className="mt-1 text-xs text-foreground-muted">{bloco.descricao}</p> : null}</div>
                    <Button size="sm" variant="outline" onClick={() => void copiar(bloco.comando, "config", `${bloco.rotulo} copiado`)}><Copy className="mr-2 h-3.5 w-3.5" />Copiar</Button>
                  </div>
                  <pre className="max-w-full overflow-x-auto whitespace-pre-wrap break-words p-4 font-mono text-xs leading-5"><code>{bloco.comando}</code></pre>
                </div>
              ))}
            </div>
            <p className="min-h-5 text-xs text-success" aria-live="polite">{copiadoConfig ? <><Check className="mr-1 inline h-3.5 w-3.5" />Configuração copiada.</> : null}</p>

            <div className="rounded-xl border border-border p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div><h3 className="font-medium">Testar credencial e endpoint</h3><p className="mt-1 text-sm text-foreground-muted">Valida a chave com initialize e tools/list. Não confirma a configuração do aplicativo local.</p></div>
                <Button variant="outline" disabled={testando || !vm.statusMcp.enabled} loading={testando} onClick={() => void executarTeste()}>Testar agora</Button>
              </div>
              <div aria-live="polite">
                {resultado?.ok && resultado.totalTools > 0 ? <InlineStatusAlert className="mt-3" variant="success" message={`Credencial válida. ${resultado.totalTools} ações disponíveis para este perfil.`} /> : null}
                {resultado?.ok && resultado.totalTools === 0 ? <InlineStatusAlert className="mt-3" variant="warning" message="A credencial é válida, mas nenhuma ação está disponível. Revise o perfil publicado e a allowlist do ambiente." /> : null}
                {resultado && !resultado.ok ? <InlineStatusAlert className="mt-3" variant="error" message={`${mensagemFalhaTeste(resultado)}${resultado.correlationId ? ` Correlation ID: ${resultado.correlationId}.` : ""}`} /> : null}
              </div>
            </div>

            <div className="rounded-xl bg-info/10 p-4 text-sm">
              <p className="flex items-center gap-2 font-medium text-info"><CheckCircle2 className="h-4 w-4" />Primeiro pedido no aplicativo</p>
              <p className="mt-2 text-foreground-muted">Depois de confirmar a conexão no {clienteSelecionado?.nome ?? "cliente"}, envie:</p>
              <p className="mt-2 rounded-lg bg-background-surface p-3 font-medium">“Liste os estágios do funil disponíveis no CRM.”</p>
            </div>
          </div>
        ) : null}

        {confirmarSaida ? (
          <div className="rounded-xl border border-warning/30 bg-warning/10 p-4" role="alert">
            <p className="text-sm font-medium">Concluir sem copiar tudo?</p>
            <p className="mt-1 text-sm text-foreground-muted">A chave será ocultada e não poderá ser recuperada. Você poderá abrir o guia novamente, mas precisará rotacioná-la se perder o segredo.</p>
            <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => setConfirmarSaida(false)}>Voltar e copiar</Button><Button size="sm" onClick={solicitarFechamento}>Ocultar e concluir</Button></div>
          </div>
        ) : null}

        {etapa === "configuracao" ? (
          <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
            <Button variant="ghost" onClick={() => setEtapa("credencial")}><ArrowLeft className="mr-2 h-4 w-4" />Voltar</Button>
            <Button onClick={solicitarFechamento}>Concluir conexão</Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
