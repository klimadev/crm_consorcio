"use client";

import { Bot, CheckCircle2, CircleDashed, Clock3, Plus, Search, SlidersHorizontal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { UseAgentesModuleReturn } from "../hooks/use-agentes-module";
import { formatarData } from "../utils";

const estadoLabel = { RASCUNHO: "Rascunho", PUBLICADO: "Publicado", INATIVO: "Inativo", NAO_INSTALADO: "Preset disponível" } as const;

export function CatalogoAgentes({ vm }: { vm: UseAgentesModuleReturn }) {
  return (
    <div className="space-y-4">
      <Card className="shadow-none">
        <CardContent className="grid gap-3 p-4 md:grid-cols-[minmax(220px,1fr)_repeat(3,minmax(140px,auto))]">
          <label className="relative block" htmlFor="busca-agentes">
            <span className="sr-only">Buscar agentes</span>
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-foreground-muted" aria-hidden="true" />
            <Input id="busca-agentes" className="pl-9" value={vm.filtros.busca} onChange={(event) => vm.setFiltros((atual) => ({ ...atual, busca: event.target.value }))} placeholder="Buscar por nome, descrição ou tool" />
          </label>
          {([
            ["categoria", "Categoria", [["todas", "Todas as categorias"], ["read", "Leitura"], ["write", "Escrita"], ["sensitive", "Sensível"], ["destructive", "Destrutiva"], ["financial_write", "Financeira"]]],
            ["estado", "Estado", [["todos", "Todos os estados"], ["PUBLICADO", "Publicados"], ["RASCUNHO", "Rascunhos"], ["INATIVO", "Inativos"], ["NAO_INSTALADO", "Não instalados"]]],
            ["origem", "Origem", [["todos", "Todas as origens"], ["presets", "Presets"], ["personalizados", "Personalizados"]]],
          ] as const).map(([campo, label, opcoes]) => (
            <label key={campo} className="text-xs font-medium text-foreground-muted">
              <span className="sr-only">{label}</span>
              <select aria-label={label} className="h-10 w-full rounded-lg border border-border bg-background-surface px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" value={vm.filtros[campo]} onChange={(event) => vm.setFiltros((atual) => ({ ...atual, [campo]: event.target.value }))}>
                {opcoes.map(([valor, texto]) => <option key={valor} value={valor}>{texto}</option>)}
              </select>
            </label>
          ))}
        </CardContent>
      </Card>

      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-foreground-muted" aria-live="polite">{vm.carregando ? "Carregando catálogo…" : `${vm.catalogo.length} ${vm.catalogo.length === 1 ? "perfil" : "perfis"}`}</p>
        <Button size="sm" onClick={vm.criarPersonalizado}><Plus className="mr-2 h-4 w-4" />Novo agente</Button>
      </div>

      {vm.carregando ? <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" aria-label="Carregando agentes">{[1, 2, 3].map((item) => <div key={item} className="h-56 animate-pulse rounded-xl border border-border bg-muted" />)}</div> : null}

      {!vm.carregando && vm.catalogo.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-6 py-14 text-center">
          <SlidersHorizontal className="mx-auto h-8 w-8 text-foreground-muted" />
          <h2 className="mt-3 font-semibold">Nenhum perfil corresponde aos filtros</h2>
          <p className="mt-1 text-sm text-foreground-muted">Limpe os filtros para rever presets e agentes instalados.</p>
          <Button variant="outline" className="mt-4" onClick={vm.limparFiltros}>Limpar filtros</Button>
        </div>
      ) : null}

      {!vm.carregando && vm.catalogo.length > 0 ? <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {vm.catalogo.map((item) => (
          <Card key={`${item.tipo}-${item.id}`} className="flex min-w-0 flex-col shadow-none hover:border-border-strong">
            <CardContent className="flex flex-1 flex-col p-5">
              <div className="flex items-start justify-between gap-3">
                <span className="rounded-lg bg-info/10 p-2 text-info"><Bot className="h-5 w-5" aria-hidden="true" /></span>
                <Badge size="sm" variant={item.estado === "PUBLICADO" ? "success" : item.estado === "INATIVO" ? "error" : "secondary"}>
                  {item.estado === "PUBLICADO" ? <CheckCircle2 className="h-3 w-3" /> : <CircleDashed className="h-3 w-3" />}{estadoLabel[item.estado]}
                </Badge>
              </div>
              <h2 className="mt-4 font-semibold text-foreground">{item.nome}</h2>
              {item.tipo === "agente" && !item.agente.compativel ? <p role="alert" className="mt-2 rounded-lg bg-destructive/10 p-2 text-xs text-destructive">Perfil incompatível: uma tool foi removida ou mudou de versão. Revise antes de executar.</p> : null}
              <p className="mt-1 line-clamp-3 text-sm text-foreground-muted">{item.descricao}</p>
              <p className="mt-3 text-xs text-foreground-muted">{item.tools.length} {item.tools.length === 1 ? "tool permitida" : "tools permitidas"}</p>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-foreground-muted"><Clock3 className="h-3.5 w-3.5" />{item.publicado_em ? `Última publicação: ${formatarData(item.publicado_em)}` : "Nenhuma publicação"}</p>
              {item.tipo === "preset" && item.preset.conectoresExternos?.length ? <details className="mt-3 rounded-lg bg-warning/10 p-3 text-xs text-foreground-muted"><summary className="cursor-pointer font-medium text-warning">Requer conectores externos</summary><ul className="mt-2 list-disc space-y-1 pl-4">{item.preset.conectoresExternos.map((conector) => <li key={conector.nome}>{conector.nome}: {conector.descricao}</li>)}</ul></details> : null}
              <div className="mt-auto flex flex-wrap gap-2 pt-5">
                <Button size="sm" variant="outline" onClick={() => item.tipo === "agente" ? vm.abrirAgente(item.agente) : vm.abrirPreset(item.preset)}>{item.tipo === "agente" ? "Configurar" : "Usar preset"}</Button>
                {item.tipo === "agente" && item.estado !== "RASCUNHO" && item.agente.pode_editar ? <Button size="sm" variant="ghost" onClick={() => void vm.alternarEstado(item.agente)}>{item.estado === "INATIVO" ? "Reativar" : "Desativar"}</Button> : null}
              </div>
            </CardContent>
          </Card>
        ))}
      </div> : null}
    </div>
  );
}
