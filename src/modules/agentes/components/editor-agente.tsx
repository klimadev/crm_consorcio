"use client";

import { useMemo, useState } from "react";
import { FlaskConical, Save, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { OptimisticSync } from "@/components/ui/optimistic-sync";
import { Textarea } from "@/components/ui/textarea";
import type { CategoriaEfeito } from "@/lib/dominio";
import type { UseAgentesModuleReturn } from "../hooks/use-agentes-module";
const LIMITE_INSTRUCOES = 20000;
const categorias: Array<[CategoriaEfeito, string, string]> = [
  ["read", "Leitura", "Consultas sem alteração de dados."],
  ["write", "Escrita comum", "Pode exigir aprovação ou operar autonomamente no rollout compatível."],
  ["sensitive", "Sensível", "Sempre exige aprovação específica."],
  ["destructive", "Destrutiva", "Sempre exige aprovação específica."],
  ["financial_write", "Escrita financeira", "Sempre exige aprovação específica."],
];

export function EditorAgente({ vm }: { vm: UseAgentesModuleReturn }) {
  const [buscaTool, setBuscaTool] = useState("");
  const [categoriaTool, setCategoriaTool] = useState("todas");
  const [confirmarPublicacao, setConfirmarPublicacao] = useState(false);
  const draft = vm.draft;
  const grupos = useMemo(() => {
    const busca = buscaTool.trim().toLocaleLowerCase("pt-BR");
    const filtradas = vm.tools.filter((tool) => (categoriaTool === "todas" || tool.categoria === categoriaTool) && (!busca || `${tool.nome} ${tool.descricao} ${tool.dominio}`.toLocaleLowerCase("pt-BR").includes(busca)));
    return Object.groupBy(filtradas, (tool) => tool.dominio);
  }, [buscaTool, categoriaTool, vm.tools]);

  if (!draft) {
    return <div className="rounded-xl border border-dashed border-border p-12 text-center"><h2 className="font-semibold">Nenhum agente em edição</h2><p className="mt-2 text-sm text-foreground-muted">Escolha um preset ou crie um perfil personalizado.</p><Button className="mt-4" onClick={() => vm.setSecao("catalogo")}>Abrir catálogo</Button></div>;
  }

  const editavel = !vm.agenteSelecionado || vm.agenteSelecionado.pode_editar;
  const instrucoesInvalidas = !draft.instrucoes.trim() || draft.instrucoes.length > LIMITE_INSTRUCOES;
  const whatsapp = /whats\s*app|evolution/i.test(buscaTool);

  return (
    <OptimisticSync active={vm.salvando || vm.publicando} label={vm.publicando ? "Publicando snapshot imutável…" : "Salvando rascunho sem alterar a versão publicada…"} variant="info" className="space-y-4 border-none p-0 opacity-100">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <Card className="shadow-none">
            <CardHeader><div className="flex flex-wrap items-center justify-between gap-3"><CardTitle>Instruções e identidade</CardTitle><Badge variant={draft.estado === "PUBLICADO" && !vm.alterado ? "success" : "warning"}>{vm.alterado ? "Alterações não salvas" : draft.estado === "PUBLICADO" ? "Versão publicada" : "Rascunho"}</Badge></div></CardHeader>
            <CardContent className="space-y-4">
              {!editavel ? <p role="note" className="rounded-lg bg-warning/10 p-3 text-sm text-warning">Somente o criador ou o perfil EMPRESA pode editar este agente compartilhado.</p> : null}
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-sm font-medium" htmlFor="nome-agente">Nome<Input id="nome-agente" className="mt-1.5" required maxLength={100} disabled={!editavel} value={draft.nome} onChange={(event) => vm.atualizarDraft({ nome: event.target.value })} /></label>
                <label className="text-sm font-medium" htmlFor="visibilidade-agente">Visibilidade<select id="visibilidade-agente" className="mt-1.5 h-10 w-full rounded-lg border border-border bg-background-surface px-3 text-sm disabled:opacity-60" disabled={!editavel} value={draft.visibilidade} onChange={(event) => vm.atualizarDraft({ visibilidade: event.target.value as typeof draft.visibilidade })}><option value="PESSOAL">Pessoal</option><option value="EMPRESA">Empresa</option></select></label>
              </div>
              <label className="block text-sm font-medium" htmlFor="descricao-agente">Descrição<Textarea id="descricao-agente" className="mt-1.5" maxLength={500} disabled={!editavel} value={draft.descricao} onChange={(event) => vm.atualizarDraft({ descricao: event.target.value })} /></label>
              <label className="block text-sm font-medium" htmlFor="instrucoes-agente">Instruções do agente</label>
              <p id="ajuda-instrucoes" className="-mt-2 text-xs text-foreground-muted">Defina objetivo, limites, evidências necessárias e quando solicitar revisão humana.</p>
              <Textarea id="instrucoes-agente" aria-describedby="ajuda-instrucoes contador-instrucoes" aria-invalid={instrucoesInvalidas} className="min-h-72 font-mono text-xs leading-6" disabled={!editavel} value={draft.instrucoes} onChange={(event) => vm.atualizarDraft({ instrucoes: event.target.value })} />
              <div className="flex justify-between gap-3 text-xs"><span className="text-destructive">{instrucoesInvalidas ? "Informe entre 1 e 20.000 caracteres." : ""}</span><span id="contador-instrucoes" className={draft.instrucoes.length > LIMITE_INSTRUCOES ? "text-destructive" : "text-foreground-muted"}>{draft.instrucoes.length.toLocaleString("pt-BR")} / {LIMITE_INSTRUCOES.toLocaleString("pt-BR")}</span></div>
              <details className="rounded-lg border border-border p-4"><summary className="cursor-pointer text-sm font-medium">Configurações avançadas</summary><label className="mt-4 block text-sm font-medium" htmlFor="modo-agente">Modo de ativação<select id="modo-agente" className="mt-1.5 h-10 w-full rounded-lg border border-border bg-background-surface px-3 text-sm" disabled={!editavel} value={draft.modo} onChange={(event) => vm.atualizarDraft({ modo: event.target.value as typeof draft.modo })}><option value="SELECAO">Seleção manual</option><option value="AUTOMATICO">Automático</option><option value="HANDOFF">Handoff humano</option></select></label></details>
            </CardContent>
          </Card>

          <Card className="shadow-none">
            <CardHeader><CardTitle>Tools permitidas</CardTitle><p className="text-sm text-foreground-muted">Somente a allowlist do CRM. Nenhuma chamada LLM ou WhatsApp é feita pelo CRM.</p></CardHeader>
            <CardContent>
              <div className="grid gap-3 sm:grid-cols-[1fr_180px]"><label htmlFor="busca-tools"><span className="sr-only">Buscar tools</span><Input id="busca-tools" value={buscaTool} onChange={(event) => setBuscaTool(event.target.value)} placeholder="Buscar por nome ou domínio" /></label><label htmlFor="categoria-tools"><span className="sr-only">Filtrar categoria de tool</span><select id="categoria-tools" aria-label="Filtrar categoria de tool" className="h-10 w-full rounded-lg border border-border bg-background-surface px-3 text-sm" value={categoriaTool} onChange={(event) => setCategoriaTool(event.target.value)}><option value="todas">Todas as categorias</option>{categorias.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}</select></label></div>
              {whatsapp ? <output className="mt-3 block rounded-lg bg-warning/10 p-3 text-sm text-warning">WhatsApp não está disponível no MCP e não pode ser adicionado por nome, URL ou configuração arbitrária.</output> : null}
              <div className="mt-4 space-y-4">{Object.entries(grupos).map(([dominio, tools]) => <section key={dominio} aria-labelledby={`dominio-${dominio}`}><h3 id={`dominio-${dominio}`} className="text-xs font-semibold uppercase tracking-wide text-foreground-muted">{dominio.replaceAll("_", " ")}</h3><div className="mt-2 divide-y divide-border rounded-lg border border-border">{tools?.map((tool) => <label key={tool.nome} className="flex cursor-pointer items-start gap-3 p-3 hover:bg-muted/50"><input type="checkbox" aria-label={`Permitir ${tool.nome}`} className="mt-1 h-4 w-4 accent-current" disabled={!editavel} checked={draft.tools.some((selecionada) => selecionada.nome === tool.nome)} onChange={(event) => vm.alternarTool(tool.nome, event.target.checked)} /><span className="min-w-0 flex-1"><span className="block break-words text-sm font-medium">{tool.nome} <span className="font-normal text-foreground-muted">v{tool.versao}</span></span><span className="mt-0.5 block text-xs text-foreground-muted">{tool.descricao}</span></span><Badge size="sm" variant={"secondary"}>{tool.categoria}</Badge></label>)}</div></section>)}</div>
              {!Object.keys(grupos).length && !whatsapp ? <p className="mt-4 rounded-lg border border-dashed border-border p-5 text-center text-sm text-foreground-muted">Nenhuma tool permitida corresponde à busca.</p> : null}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4 xl:sticky xl:top-4 xl:self-start">
          <Card className="shadow-none"><CardContent className="space-y-3 p-4"><Button className="w-full" disabled={!editavel || instrucoesInvalidas || !draft.nome.trim() || vm.salvando || vm.publicando} loading={vm.salvando} onClick={() => void vm.salvar()}><Save className="mr-2 h-4 w-4" />Salvar rascunho</Button><Button className="w-full" variant="success" disabled={!editavel || instrucoesInvalidas || !draft.nome.trim() || vm.salvando || vm.publicando} loading={vm.publicando} onClick={() => setConfirmarPublicacao(true)}><Send className="mr-2 h-4 w-4" />Publicar nova versão</Button><Button className="w-full" variant="outline" disabled={!draft.id} onClick={() => vm.setSecao("teste")}><FlaskConical className="mr-2 h-4 w-4" />Testar tools</Button><p className="text-xs leading-5 text-foreground-muted">Salvar nunca publica. Publicar cria uma versão imutável; edições posteriores ficam em um novo rascunho.</p></CardContent></Card>
        </div>
      </div>
      <Dialog open={confirmarPublicacao} onOpenChange={setConfirmarPublicacao}><DialogContent><DialogHeader><DialogTitle>Publicar esta versão?</DialogTitle><DialogDescription>Um snapshot imutável das instruções, tools, autonomia e modo ficará disponível para clientes MCP autorizados.</DialogDescription></DialogHeader><DialogFooter><Button variant="outline" onClick={() => setConfirmarPublicacao(false)}>Cancelar</Button><Button variant="success" onClick={() => { setConfirmarPublicacao(false); void vm.publicar(); }}>Confirmar publicação</Button></DialogFooter></DialogContent></Dialog>
    </OptimisticSync>
  );
}
