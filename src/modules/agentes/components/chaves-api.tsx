"use client";

import { useState } from "react";
import { AlertCircle, CheckCircle2, Edit2, KeyRound, Plus, RefreshCw, ShieldAlert, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { OptimisticSync } from "@/components/ui/optimistic-sync";
import type { UseAgentesModuleReturn } from "../hooks/use-agentes-module";
import type { ChaveApi } from "../types";
import { formatarData } from "../utils";
import { ConexaoMcp } from "./conexao-mcp";

function estadoChave(chave: ChaveApi) {
  if (chave.estado === "REVOGADA") return { label: "Revogada", variant: "error" as const, icone: <ShieldAlert className="h-3 w-3" /> };
  if (chave.expira_em && new Date(chave.expira_em) <= new Date()) return { label: "Expirada", variant: "warning" as const, icone: <AlertCircle className="h-3 w-3" /> };
  return { label: "Ativa", variant: "success" as const, icone: <CheckCircle2 className="h-3 w-3" /> };
}

export function ChavesApi({ vm }: { vm: UseAgentesModuleReturn }) {
  const [guiaAberto, setGuiaAberto] = useState(true);
  const [renomeando, setRenomeando] = useState<{ chave: ChaveApi; nome: string } | null>(null);
  const [revogando, setRevogando] = useState<ChaveApi | null>(null);
  const [rotacionando, setRotacionando] = useState<ChaveApi | null>(null);

  function abrirGuia() {
    setGuiaAberto(true);
    requestAnimationFrame(() => document.getElementById("conexao-mcp")?.scrollIntoView({ block: "start" }));
  }

  async function renomear() {
    if (!renomeando) return;
    const ok = await vm.renomearChave(renomeando.chave, renomeando.nome);
    if (ok) setRenomeando(null);
  }

  async function revogar() {
    if (!revogando) return;
    const chave = revogando;
    setRevogando(null);
    await vm.revogarChave(chave);
  }

  async function rotacionar() {
    if (!rotacionando) return;
    const chave = rotacionando;
    setRotacionando(null);
    if (await vm.rotacionarChave(chave)) abrirGuia();
  }

  return (
    <div className="space-y-5">
      {guiaAberto ? <ConexaoMcp vm={vm} onFechar={() => setGuiaAberto(false)} /> : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-semibold">Suas conexões</h2>
          <p className="text-sm text-foreground-muted">Prefixo, perfil padrão e metadados. O segredo nunca é recuperável depois de ocultado.</p>
        </div>
        <Button variant={guiaAberto ? "outline" : "default"} onClick={abrirGuia}><Plus className="mr-2 h-4 w-4" />Nova conexão</Button>
      </div>

      {vm.carregando ? (
        <output className="block space-y-3" aria-label="Carregando conexões">
          {[1, 2].map((item) => <div key={item} className="h-28 animate-pulse rounded-xl bg-muted" />)}
        </output>
      ) : null}

      {!vm.carregando && !vm.chaves.length ? (
        <div className="rounded-xl border border-dashed border-border p-8 text-center sm:p-12">
          <KeyRound className="mx-auto h-8 w-8 text-foreground-muted" />
          <h3 className="mt-3 font-semibold">Nenhuma conexão criada</h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-foreground-muted">Use o guia para criar uma chave e copiar a configuração do seu aplicativo.</p>
          <Button className="mt-4" variant="outline" onClick={abrirGuia}>Conectar meu primeiro agente</Button>
        </div>
      ) : null}

      {!vm.carregando && vm.chaves.length ? (
        <div className="space-y-3" aria-label="Conexões MCP">
          {vm.chaves.map((chave) => {
            const estado = estadoChave(chave);
            const agente = chave.agente_padrao_id ? vm.agentes.find((item) => item.id === chave.agente_padrao_id) : null;
            return (
              <OptimisticSync key={chave.id} active={vm.operacaoChave === chave.id} label="Sincronizando estado da conexão…">
                <Card className="shadow-none">
                  <CardContent className="flex flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-medium">{chave.nome}</h3>
                        <Badge size="sm" variant={estado.variant}>{estado.icone}{estado.label}</Badge>
                      </div>
                      <p className="mt-2 break-all font-mono text-sm text-foreground-muted">mcp_{chave.prefixo}_••••••••••••</p>
                      <dl className="mt-3 grid gap-3 text-xs sm:grid-cols-2 xl:grid-cols-4">
                        <div><dt className="text-foreground-muted">Perfil padrão</dt><dd className="mt-1 font-medium text-foreground">{agente?.nome ?? (chave.agente_padrao_id ? "Perfil indisponível" : "Selecionado pelo cliente")}</dd></div>
                        <div><dt className="text-foreground-muted">Criada</dt><dd className="mt-1 text-foreground">{formatarData(chave.criado_em)}</dd></div>
                        <div><dt className="text-foreground-muted">Último uso</dt><dd className="mt-1 text-foreground">{chave.ultimo_uso_em ? formatarData(chave.ultimo_uso_em) : "Nunca utilizada"}</dd></div>
                        <div><dt className="text-foreground-muted">Expiração</dt><dd className="mt-1 text-foreground">{chave.expira_em ? formatarData(chave.expira_em) : "Sem expiração"}</dd></div>
                      </dl>
                    </div>
                    {chave.estado === "ATIVA" ? (
                      <div className="flex shrink-0 flex-wrap gap-2">
                        <Button size="sm" variant="outline" disabled={vm.operacaoChave !== null} onClick={() => setRenomeando({ chave, nome: chave.nome })}><Edit2 className="mr-2 h-4 w-4" />Renomear</Button>
                        <Button size="sm" variant="outline" disabled={vm.operacaoChave !== null} onClick={() => setRotacionando(chave)}><RefreshCw className="mr-2 h-4 w-4" />Rotacionar</Button>
                        <Button size="sm" variant="destructive" disabled={vm.operacaoChave !== null} onClick={() => setRevogando(chave)}><Trash2 className="mr-2 h-4 w-4" />Revogar</Button>
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              </OptimisticSync>
            );
          })}
        </div>
      ) : null}

      <Dialog open={Boolean(renomeando)} onOpenChange={(aberto) => { if (!aberto) setRenomeando(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Renomear conexão</DialogTitle><DialogDescription>O nome só altera a identificação no CRM; a credencial continua a mesma.</DialogDescription></DialogHeader>
          <label className="block text-sm font-medium" htmlFor="novo-nome-chave">Nome
            <Input id="novo-nome-chave" className="mt-1.5" maxLength={80} value={renomeando?.nome ?? ""} onChange={(event) => setRenomeando((atual) => atual ? { ...atual, nome: event.target.value } : null)} />
          </label>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenomeando(null)}>Cancelar</Button>
            <Button onClick={() => void renomear()} disabled={!renomeando?.nome.trim() || renomeando.nome.trim() === renomeando.chave.nome || vm.operacaoChave !== null} loading={vm.operacaoChave === renomeando?.chave.id}>Salvar nome</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(revogando)} onOpenChange={(aberto) => { if (!aberto) setRevogando(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle className="flex items-center gap-2"><ShieldAlert className="h-5 w-5 text-destructive" />Revogar conexão?</DialogTitle><DialogDescription>A chave “{revogando?.nome}” deixará de autorizar requisições imediatamente. Esta ação não pode ser desfeita.</DialogDescription></DialogHeader>
          <DialogFooter><Button variant="outline" onClick={() => setRevogando(null)}>Cancelar</Button><Button variant="destructive" onClick={() => void revogar()}>Revogar definitivamente</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(rotacionando)} onOpenChange={(aberto) => { if (!aberto) setRotacionando(null); }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Rotacionar e configurar?</DialogTitle><DialogDescription>A conexão atual deixará de funcionar imediatamente. Copie a nova chave e atualize todos os clientes que usam “{rotacionando?.nome}”. Aprovações e idempotências da chave antiga não serão transferidas.</DialogDescription></DialogHeader>
          <DialogFooter><Button variant="outline" onClick={() => setRotacionando(null)}>Cancelar</Button><Button onClick={() => void rotacionar()}>Rotacionar e configurar</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
