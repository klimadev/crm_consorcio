"use client";

import { useState } from "react";
import { Copy, KeyRound, Plus, RefreshCw, ShieldAlert, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { OptimisticSync } from "@/components/ui/optimistic-sync";
import { useToast } from "@/components/ui/toast";
import type { ChaveApi } from "../types";
import type { UseAgentesModuleReturn } from "../hooks/use-agentes-module";
import { formatarData } from "../utils";

export function ChavesApi({ vm }: { vm: UseAgentesModuleReturn }) {
  const { addToast } = useToast();
  const [criacaoAberta, setCriacaoAberta] = useState(false);
  const [nome, setNome] = useState("");
  const [expiraEm, setExpiraEm] = useState("");
  const [agenteId, setAgenteId] = useState("");
  const [revogando, setRevogando] = useState<ChaveApi | null>(null);
  const [rotacionando, setRotacionando] = useState<ChaveApi | null>(null);
  const [copiado, setCopiado] = useState(false);

  async function copiarSegredo() {
    if (!vm.segredo) return;
    try {
      await navigator.clipboard.writeText(vm.segredo.segredo);
      setCopiado(true);
      addToast({ type: "success", title: "API key copiada", description: "Armazene-a em um gerenciador de segredos." });
    } catch {
      addToast({ type: "error", title: "Não foi possível copiar", description: "Selecione o segredo manualmente e copie antes de fechar." });
    }
  }

  function fecharSegredo() {
    if (!copiado) return;
    vm.setSegredo(null);
    setCopiado(false);
  }

  async function criar() {
    const ok = await vm.criarChave({ nome, expira_em: expiraEm ? new Date(`${expiraEm}T23:59:59.999Z`).toISOString() : null, agente_padrao_id: agenteId || null });
    if (ok) {
      setCriacaoAberta(false);
      setNome("");
      setExpiraEm("");
      setAgenteId("");
      setCopiado(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"><div><h2 className="font-semibold">Credenciais pessoais MCP</h2><p className="text-sm text-foreground-muted">A listagem mostra somente prefixo e metadados. O segredo completo aparece uma única vez.</p></div><Button onClick={() => setCriacaoAberta(true)}><Plus className="mr-2 h-4 w-4" />Nova API key</Button></div>
      {vm.carregando ? <div className="space-y-3" aria-label="Carregando API keys">{[1, 2].map((item) => <div key={item} className="h-28 animate-pulse rounded-xl bg-muted" />)}</div> : null}
      {!vm.carregando && !vm.chaves.length ? <div className="rounded-xl border border-dashed border-border p-12 text-center"><KeyRound className="mx-auto h-8 w-8 text-foreground-muted" /><h3 className="mt-3 font-semibold">Nenhuma API key criada</h3><p className="mt-1 text-sm text-foreground-muted">Crie uma credencial para conectar seu cliente MCP.</p><Button className="mt-4" variant="outline" onClick={() => setCriacaoAberta(true)}>Criar primeira key</Button></div> : null}
      <div className="space-y-3">{!vm.carregando && vm.chaves.map((chave) => <OptimisticSync key={chave.id} active={vm.operacaoChave === chave.id} label="Sincronizando estado da credencial…"><Card className="shadow-none"><CardContent className="flex flex-col gap-4 p-4 md:flex-row md:items-center md:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h3 className="font-medium">{chave.nome}</h3><Badge size="sm" variant={chave.estado === "ATIVA" ? "success" : "error"}>{chave.estado === "ATIVA" ? "Ativa" : "Revogada"}</Badge></div><p className="mt-2 font-mono text-sm text-foreground-muted">mcp_{chave.prefixo}_••••••••••••</p><dl className="mt-2 grid gap-1 text-xs text-foreground-muted sm:grid-cols-2"><div><dt className="inline">Criada: </dt><dd className="inline">{formatarData(chave.criado_em)}</dd></div><div><dt className="inline">Último uso: </dt><dd className="inline">{formatarData(chave.ultimo_uso_em)}</dd></div><div><dt className="inline">Expira: </dt><dd className="inline">{chave.expira_em ? formatarData(chave.expira_em) : "Sem expiração"}</dd></div><div><dt className="inline">Titular: </dt><dd className="inline">{chave.tipo_titular === "CONTA_EMPRESA" ? "Conta empresa" : "Funcionário"}</dd></div></dl></div>{chave.estado === "ATIVA" ? <div className="flex shrink-0 flex-wrap gap-2"><Button size="sm" variant="outline" disabled={vm.operacaoChave !== null} onClick={() => setRotacionando(chave)}><RefreshCw className="mr-2 h-4 w-4" />Rotacionar</Button><Button size="sm" variant="destructive" disabled={vm.operacaoChave !== null} onClick={() => setRevogando(chave)}><Trash2 className="mr-2 h-4 w-4" />Revogar</Button></div> : null}</CardContent></Card></OptimisticSync>)}</div>

      <Dialog open={criacaoAberta} onOpenChange={setCriacaoAberta}><DialogContent><DialogHeader><DialogTitle>Criar API key pessoal</DialogTitle><DialogDescription>A credencial herda suas permissões atuais a cada requisição.</DialogDescription></DialogHeader><div className="space-y-4"><label className="block text-sm font-medium" htmlFor="nome-chave">Nome<Input id="nome-chave" className="mt-1.5" maxLength={80} value={nome} onChange={(event) => setNome(event.target.value)} placeholder="Ex.: Claude no notebook" /></label><label className="block text-sm font-medium" htmlFor="expiracao-chave">Expiração (opcional)<Input id="expiracao-chave" className="mt-1.5" type="date" min={new Date().toISOString().slice(0, 10)} value={expiraEm} onChange={(event) => setExpiraEm(event.target.value)} /></label><label className="block text-sm font-medium" htmlFor="agente-padrao-chave">Agente padrão (opcional)<select id="agente-padrao-chave" className="mt-1.5 h-10 w-full rounded-lg border border-border bg-background-surface px-3 text-sm" value={agenteId} onChange={(event) => setAgenteId(event.target.value)}><option value="">Selecionar pelo cliente</option>{vm.agentes.filter((agente) => agente.estado === "PUBLICADO").map((agente) => <option key={agente.id} value={agente.id}>{agente.nome}</option>)}</select></label></div><DialogFooter><Button variant="outline" onClick={() => setCriacaoAberta(false)}>Cancelar</Button><Button disabled={!nome.trim() || vm.operacaoChave === "nova"} loading={vm.operacaoChave === "nova"} onClick={() => void criar()}>Criar e revelar</Button></DialogFooter></DialogContent></Dialog>

      <Dialog open={Boolean(vm.segredo)} onOpenChange={(aberto) => { if (!aberto) fecharSegredo(); }}><DialogContent onEscapeKeyDown={(event) => { if (!copiado) event.preventDefault(); }} onPointerDownOutside={(event) => { if (!copiado) event.preventDefault(); }}><DialogHeader><DialogTitle>Copie o segredo agora</DialogTitle><DialogDescription>Esta é a única exibição. Depois de fechar, será necessário rotacionar a key se o segredo for perdido.</DialogDescription></DialogHeader><div className="rounded-lg border border-warning/30 bg-warning/10 p-3"><label htmlFor="segredo-api" className="text-xs font-medium text-warning">API key completa</label><Input id="segredo-api" readOnly value={vm.segredo?.segredo ?? ""} onFocus={(event) => event.target.select()} className="mt-2 font-mono text-xs" /></div><label className="flex items-start gap-2 text-sm"><input type="checkbox" aria-label="Confirmo que copiei e armazenei o segredo em local seguro" className="mt-1 h-4 w-4" checked={copiado} onChange={(event) => setCopiado(event.target.checked)} />Confirmo que copiei e armazenei o segredo em local seguro.</label><DialogFooter><Button variant="outline" onClick={() => void copiarSegredo()}><Copy className="mr-2 h-4 w-4" />Copiar segredo</Button><Button disabled={!copiado} onClick={fecharSegredo}>Concluir e ocultar</Button></DialogFooter></DialogContent></Dialog>

      <Dialog open={Boolean(revogando)} onOpenChange={(aberto) => { if (!aberto) setRevogando(null); }}><DialogContent><DialogHeader><DialogTitle className="flex items-center gap-2"><ShieldAlert className="h-5 w-5 text-destructive" />Revogar API key?</DialogTitle><DialogDescription>A key “{revogando?.nome}” deixará de autorizar requisições imediatamente. Esta ação não pode ser desfeita.</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" onClick={() => setRevogando(null)}>Cancelar</Button><Button variant="destructive" onClick={() => { const chave = revogando; setRevogando(null); if (chave) void vm.revogarChave(chave); }}>Revogar definitivamente</Button></DialogFooter></DialogContent></Dialog>

      <Dialog open={Boolean(rotacionando)} onOpenChange={(aberto) => { if (!aberto) setRotacionando(null); }}><DialogContent><DialogHeader><DialogTitle>Rotacionar API key?</DialogTitle><DialogDescription>Uma nova credencial será criada e a antiga será revogada atomicamente, sem janela de sobreposição. O novo segredo aparecerá uma única vez.</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" onClick={() => setRotacionando(null)}>Cancelar</Button><Button onClick={() => { const chave = rotacionando; setRotacionando(null); setCopiado(false); if (chave) void vm.rotacionarChave(chave); }}>Rotacionar agora</Button></DialogFooter></DialogContent></Dialog>
    </div>
  );
}
