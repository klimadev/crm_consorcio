"use client";

import { useState } from "react";
import { AlertTriangle, FlaskConical, Play, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import type { UseAgentesModuleReturn } from "../hooks/use-agentes-module";

export function TesteAgente({ vm }: { vm: UseAgentesModuleReturn }) {
  const [confirmacao, setConfirmacao] = useState<"dry" | "real" | null>(null);
  const tool = vm.toolsDoAgente.find((item) => item.nome === vm.toolTeste);
  const destrutiva = tool?.categoria === "destructive";

  function solicitar(dryRun: boolean) {
    if (destrutiva || !dryRun) setConfirmacao(dryRun ? "dry" : "real");
    else void vm.executarTeste(true);
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
      <Card className="shadow-none"><CardHeader><CardTitle className="flex items-center gap-2"><FlaskConical className="h-5 w-5 text-info" />Plano manual de tool</CardTitle><p className="text-sm text-foreground-muted">Você escolhe a tool e os argumentos. O CRM não executa LLM, não escolhe ações e não envia WhatsApp.</p></CardHeader><CardContent className="space-y-4">
        <label className="block text-sm font-medium">Agente para testar<select className="mt-1.5 h-10 w-full rounded-lg border border-border bg-background-surface px-3 text-sm" value={vm.draft?.id ?? ""} onChange={(event) => { const agente = vm.agentes.find((item) => item.id === event.target.value); if (agente) { vm.abrirAgente(agente); vm.setSecao("teste"); } }}><option value="">Selecione um agente salvo</option>{vm.agentes.map((agente) => <option key={agente.id} value={agente.id}>{agente.nome} — {agente.estado}</option>)}</select></label>
        <label className="block text-sm font-medium">Tool permitida<select className="mt-1.5 h-10 w-full rounded-lg border border-border bg-background-surface px-3 text-sm" disabled={!vm.draft?.id} value={vm.toolTeste} onChange={(event) => vm.setToolTeste(event.target.value)}><option value="">Selecione uma tool</option>{vm.toolsDoAgente.map((item) => <option key={item.nome} value={item.nome}>{item.nome} — {item.categoria}</option>)}</select></label>
        {tool ? <div className="rounded-lg bg-muted p-3 text-sm"><p>{tool.descricao}</p><p className="mt-1 text-xs text-foreground-muted">Domínio: {tool.dominio} · Contrato v{tool.versao}</p></div> : null}
        <label className="block text-sm font-medium" htmlFor="argumentos-teste">Argumentos JSON</label><Textarea id="argumentos-teste" className="min-h-52 font-mono text-xs" spellCheck={false} value={vm.argumentosTeste} onChange={(event) => vm.setArgumentosTeste(event.target.value)} aria-describedby="ajuda-argumentos" /><p id="ajuda-argumentos" className="-mt-2 text-xs text-foreground-muted">Use um objeto JSON válido. Não informe segredos ou payloads sensíveis no histórico.</p>
        <div className="flex flex-col gap-2 sm:flex-row"><Button variant="outline" disabled={!vm.draft?.id || vm.agenteSelecionado?.compativel === false || !vm.toolTeste || vm.testando !== null} loading={vm.testando === "dry"} onClick={() => solicitar(true)}><FlaskConical className="mr-2 h-4 w-4" />Executar dry-run</Button><Button variant="success" disabled={!vm.draft?.id || vm.agenteSelecionado?.compativel === false || !vm.toolTeste || destrutiva || vm.testando !== null} title={destrutiva ? "Operações destrutivas são testadas somente em dry-run." : undefined} loading={vm.testando === "real"} onClick={() => solicitar(false)}><Play className="mr-2 h-4 w-4" />Executar de verdade</Button></div>
        <p className="rounded-lg bg-info/10 p-3 text-xs leading-5 text-info">Dry-run de escrita valida autorização e aprovação em transação revertida, sem commit, arquivos, exportação, cache invalidation ou efeitos externos. Execução real é uma ação separada e segue aprovação e idempotência.</p>
      </CardContent></Card>

      <div className="space-y-4"><Card className="shadow-none"><CardHeader><CardTitle>Resultado</CardTitle></CardHeader><CardContent>
        {!vm.resultadoTeste && !vm.erroTeste ? <p className="text-sm text-foreground-muted">Nenhum teste executado nesta sessão.</p> : null}
        {vm.erroTeste ? <div role="alert" className="rounded-lg border border-destructive/25 bg-destructive/10 p-3"><p className="text-sm font-medium text-destructive">O teste não foi concluído</p><p className="mt-1 text-sm">{vm.erroTeste.mensagem}</p>{vm.erroTeste.codigo ? <p className="mt-2 text-xs">Categoria: {vm.erroTeste.codigo}</p> : null}{vm.erroTeste.correlationId ? <p className="mt-1 break-all font-mono text-xs">Correlation ID: {vm.erroTeste.correlationId}</p> : null}</div> : null}
        {vm.resultadoTeste ? <output className="block space-y-3"><div className="flex flex-wrap gap-2"><Badge variant={vm.resultadoTeste.resultado === "SUCESSO" ? "success" : "warning"}>{vm.resultadoTeste.resultado}</Badge><Badge variant="secondary">{vm.resultadoTeste.dry_run ? "Dry-run" : "Execução real"}</Badge></div><dl className="space-y-2 text-sm"><div><dt className="text-xs text-foreground-muted">Tool</dt><dd className="break-words font-mono">{vm.resultadoTeste.tool}</dd></div><div><dt className="text-xs text-foreground-muted">Decisão</dt><dd>{vm.resultadoTeste.decisao}</dd></div><div><dt className="text-xs text-foreground-muted">Correlation ID</dt><dd className="break-all font-mono text-xs">{vm.resultadoTeste.correlation_id}</dd></div></dl>{vm.resultadoTeste.detalhes !== undefined ? <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-xs">{JSON.stringify(vm.resultadoTeste.detalhes, null, 2)}</pre> : null}</output> : null}
      </CardContent></Card><Card className="shadow-none"><CardContent className="p-4 text-xs leading-5 text-foreground-muted"><ShieldCheck className="mb-2 h-5 w-5 text-success" />Toda decisão fica no histórico com tool, recurso redigido, resultado e correlation ID.</CardContent></Card></div>

      <Dialog open={confirmacao !== null} onOpenChange={(aberto) => { if (!aberto) setConfirmacao(null); }}><DialogContent><DialogHeader><DialogTitle className="flex items-center gap-2">{confirmacao === "real" ? <AlertTriangle className="h-5 w-5 text-warning" /> : <FlaskConical className="h-5 w-5 text-info" />}{confirmacao === "real" ? "Confirmar execução real?" : "Confirmar dry-run destrutivo"}</DialogTitle><DialogDescription>{confirmacao === "real" ? `A tool ${tool?.nome ?? "selecionada"} sairá do dry-run e poderá alterar dados após o fluxo normal de aprovação. Revise os argumentos antes de continuar.` : "A operação será somente simulada e revertida. Nenhum registro será excluído ou alterado."}</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" onClick={() => setConfirmacao(null)}>Cancelar</Button><Button variant={confirmacao === "real" ? "success" : "default"} onClick={() => { const modo = confirmacao; setConfirmacao(null); if (modo) void vm.executarTeste(modo === "dry", true); }}>{confirmacao === "real" ? "Executar de verdade" : "Executar somente dry-run"}</Button></DialogFooter></DialogContent></Dialog>
    </div>
  );
}
