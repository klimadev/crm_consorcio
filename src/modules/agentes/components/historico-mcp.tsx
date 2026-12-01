"use client";

import { ChevronLeft, ChevronRight, History, SearchX } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { UseAgentesModuleReturn } from "../hooks/use-agentes-module";
import { formatarData } from "../utils";

export function HistoricoMcp({ vm }: { vm: UseAgentesModuleReturn }) {
  const filtros = vm.filtrosAuditoria;
  return (
    <div className="space-y-4">
      <Card className="shadow-none"><CardContent className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-5">
        <label className="text-xs font-medium text-foreground-muted">Agente<select className="mt-1 h-10 w-full rounded-lg border border-border bg-background-surface px-2 text-sm text-foreground" value={filtros.agente_id} onChange={(event) => vm.aplicarFiltrosAuditoria({ agente_id: event.target.value })}><option value="">Todos</option>{vm.agentes.map((agente) => <option key={agente.id} value={agente.id}>{agente.nome}</option>)}</select></label>
        <label className="text-xs font-medium text-foreground-muted">Tool<select className="mt-1 h-10 w-full rounded-lg border border-border bg-background-surface px-2 text-sm text-foreground" value={filtros.tool} onChange={(event) => vm.aplicarFiltrosAuditoria({ tool: event.target.value })}><option value="">Todas</option>{vm.tools.map((tool) => <option key={tool.nome} value={tool.nome}>{tool.nome}</option>)}</select></label>
        <label className="text-xs font-medium text-foreground-muted">Resultado<select className="mt-1 h-10 w-full rounded-lg border border-border bg-background-surface px-2 text-sm text-foreground" value={filtros.resultado} onChange={(event) => vm.aplicarFiltrosAuditoria({ resultado: event.target.value })}><option value="">Todos</option><option value="SUCESSO">Sucesso</option><option value="ERRO">Erro</option><option value="NEGADA">Negada</option></select></label>
        <label className="text-xs font-medium text-foreground-muted" htmlFor="historico-de">De<Input id="historico-de" aria-label="Histórico a partir de" type="date" className="mt-1" value={filtros.de} onChange={(event) => vm.aplicarFiltrosAuditoria({ de: event.target.value })} /></label>
        <label className="text-xs font-medium text-foreground-muted" htmlFor="historico-ate">Até<Input id="historico-ate" aria-label="Histórico até" type="date" className="mt-1" value={filtros.ate} onChange={(event) => vm.aplicarFiltrosAuditoria({ ate: event.target.value })} /></label>
      </CardContent></Card>
      <div className="flex items-center justify-between"><p className="text-sm text-foreground-muted" aria-live="polite">{vm.paginacao.total} eventos · sem segredos ou payloads sensíveis</p><Button size="sm" variant="ghost" onClick={() => vm.aplicarFiltrosAuditoria({ agente_id: "", tool: "", resultado: "", de: "", ate: "" })}>Limpar filtros</Button></div>
      {vm.carregandoHistorico ? <div className="space-y-2" aria-label="Carregando histórico">{[1, 2, 3, 4].map((item) => <div key={item} className="h-20 animate-pulse rounded-xl bg-muted" />)}</div> : null}
      {!vm.carregandoHistorico && !vm.eventos.length ? <div className="rounded-xl border border-dashed border-border p-12 text-center">{Object.values(filtros).some((valor, indice) => indice < 5 && Boolean(valor)) ? <SearchX className="mx-auto h-8 w-8 text-foreground-muted" /> : <History className="mx-auto h-8 w-8 text-foreground-muted" />}<h2 className="mt-3 font-semibold">Nenhum evento encontrado</h2><p className="mt-1 text-sm text-foreground-muted">Ajuste os filtros ou execute um teste manual para gerar auditoria.</p></div> : null}
      <div className="space-y-2">{!vm.carregandoHistorico && vm.eventos.map((evento) => <Card key={evento.id} className="shadow-none"><CardContent className="p-4"><div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><span className="break-words font-mono text-sm font-medium">{evento.tool}</span><Badge size="sm" variant={evento.resultado === "SUCESSO" ? "success" : evento.resultado === "NEGADA" ? "error" : "warning"}>{evento.resultado}</Badge>{evento.dry_run ? <Badge size="sm" variant="info">Dry-run</Badge> : null}</div><p className="mt-1 text-sm text-foreground-muted">{evento.agente_nome ?? "Agente não identificado"} · {evento.recurso ?? "Recurso não informado"}</p><p className="mt-2 break-all font-mono text-[11px] text-foreground-muted">Correlation ID: {evento.correlation_id}</p></div><div className="shrink-0 text-left md:text-right"><p className="text-sm">{evento.decisao}</p><time className="mt-1 block text-xs text-foreground-muted" dateTime={evento.criado_em}>{formatarData(evento.criado_em)}</time></div></div></CardContent></Card>)}</div>
      {vm.paginacao.total_paginas > 1 ? <nav className="flex items-center justify-center gap-3" aria-label="Paginação do histórico"><Button size="sm" variant="outline" disabled={filtros.pagina <= 1 || vm.carregandoHistorico} onClick={() => vm.aplicarFiltrosAuditoria({ pagina: filtros.pagina - 1 })}><ChevronLeft className="h-4 w-4" /><span className="sr-only">Página anterior</span></Button><span className="text-sm">Página {filtros.pagina} de {vm.paginacao.total_paginas}</span><Button size="sm" variant="outline" disabled={filtros.pagina >= vm.paginacao.total_paginas || vm.carregandoHistorico} onClick={() => vm.aplicarFiltrosAuditoria({ pagina: filtros.pagina + 1 })}><ChevronRight className="h-4 w-4" /><span className="sr-only">Próxima página</span></Button></nav> : null}
    </div>
  );
}
