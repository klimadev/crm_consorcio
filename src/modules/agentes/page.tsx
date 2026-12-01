"use client";

import { Bot, Braces, History, KeyRound, LayoutGrid, PencilLine, RefreshCw } from "lucide-react";
import { ModulePageHeader } from "@/components/shared/module-page-header";
import { ModulePageShell } from "@/components/shared/module-page-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CatalogoAgentes } from "./components/catalogo-agentes";
import { ChavesApi } from "./components/chaves-api";
import { EditorAgente } from "./components/editor-agente";
import { HistoricoMcp } from "./components/historico-mcp";
import { TesteAgente } from "./components/teste-agente";
import { useAgentesModule } from "./hooks/use-agentes-module";
import type { ModuloAgentesProps, SecaoAgentes } from "./types";

const secoes: Array<{ id: SecaoAgentes; nome: string; icone: typeof LayoutGrid }> = [
  { id: "catalogo", nome: "Catálogo", icone: LayoutGrid },
  { id: "editor", nome: "Editor", icone: PencilLine },
  { id: "chaves", nome: "API keys", icone: KeyRound },
  { id: "teste", nome: "Teste manual", icone: Braces },
  { id: "historico", nome: "Histórico", icone: History },
];

export function ModuloAgentes({ perfil }: ModuloAgentesProps) {
  const vm = useAgentesModule({ perfil });
  return (
    <ModulePageShell spacing="md">
      <ModulePageHeader title="Agentes MCP" subtitle="Configure perfis, credenciais e testes de tools com aprovação humana e auditoria." icon={<Bot className="h-6 w-6" />} iconTone="blue" badges={[<Badge key="mcp" variant="info">MCP pessoal</Badge>, <Badge key="external" variant="secondary">Sem LLM ou WhatsApp no CRM</Badge>]} />
      {vm.erro ? <div role="alert" className="flex flex-col gap-3 rounded-xl border border-destructive/25 bg-destructive/10 p-4 sm:flex-row sm:items-center sm:justify-between"><p className="text-sm text-destructive">{vm.erro}</p><Button size="sm" variant="outline" onClick={() => void vm.carregar()}><RefreshCw className="mr-2 h-4 w-4" />Tentar novamente</Button></div> : null}
      <div className="overflow-x-auto pb-1" role="tablist" aria-label="Seções de agentes"><div className="flex min-w-max gap-1 rounded-xl border border-border bg-background-surface p-1">{secoes.map(({ id, nome, icone: Icone }) => <button key={id} type="button" role="tab" id={`tab-${id}`} aria-selected={vm.secao === id} aria-controls={`painel-${id}`} tabIndex={vm.secao === id ? 0 : -1} onClick={() => vm.setSecao(id)} onKeyDown={(event) => { if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return; event.preventDefault(); const indice = secoes.findIndex((secao) => secao.id === id); const proximo = secoes[(indice + (event.key === "ArrowRight" ? 1 : -1) + secoes.length) % secoes.length]; vm.setSecao(proximo.id); document.getElementById(`tab-${proximo.id}`)?.focus(); }} className={`flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${vm.secao === id ? "bg-primary text-primary-foreground" : "text-foreground-muted hover:bg-muted hover:text-foreground"}`}><Icone className="h-4 w-4" aria-hidden="true" />{nome}</button>)}</div></div>
      <div role="tabpanel" id={`painel-${vm.secao}`} aria-labelledby={`tab-${vm.secao}`} tabIndex={0} className="focus-visible:outline-none">
        {vm.secao === "catalogo" ? <CatalogoAgentes vm={vm} /> : null}
        {vm.secao === "editor" ? <EditorAgente vm={vm} /> : null}
        {vm.secao === "chaves" ? <ChavesApi vm={vm} /> : null}
        {vm.secao === "teste" ? <TesteAgente vm={vm} /> : null}
        {vm.secao === "historico" ? <HistoricoMcp vm={vm} /> : null}
      </div>
    </ModulePageShell>
  );
}
