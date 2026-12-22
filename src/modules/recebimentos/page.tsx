"use client";

import { useMemo, useState } from "react";
import { Loader2, MessageCircle, Phone, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { InlineStatusAlert } from "@/components/shared/inline-status-alert";
import { cn, formataData, formataMoeda } from "@/lib/utils";
import { NotaCobranca } from "@/modules/parcelas/components/nota-cobranca";
import { ROTULOS_STATUS } from "@/lib/financeiro/vocabulario";
import type { ClienteCarteira } from "@/lib/api/recebimentos";
import type { Parcela } from "@/lib/api/parcelas";
import {
  TODAS_AS_PARCELAS,
  diasAtrasoDe,
  useCobrancaSimples,
  type SituacaoFiltro,
  type TempoFiltro,
  type UseCobrancaSimplesReturn,
} from "./hooks/use-cobranca-simples";

const CORES_AVATAR: Array<[string, string]> = [
  ["#7aa7ff", "#08111f"],
  ["#f5b84d", "#231602"],
  ["#46d39a", "#071711"],
  ["#ff6b86", "#22070d"],
  ["#6eb8ff", "#08111f"],
  ["#c084fc", "#1c0a2e"],
];

function iniciaisDe(nome: string): string {
  return nome
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte[0])
    .join("")
    .toUpperCase();
}

function Avatar({ nome, seed, grande = false }: { nome: string; seed: string; grande?: boolean }) {
  let soma = 0;
  for (const caractere of seed) soma += caractere.charCodeAt(0);
  const [fundo, texto] = CORES_AVATAR[soma % CORES_AVATAR.length];
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center rounded-full font-bold",
        grande ? "size-11 text-sm" : "size-10 text-xs",
      )}
      style={{ backgroundColor: fundo, color: texto }}
    >
      {iniciaisDe(nome)}
    </span>
  );
}

function rotuloEscopo(vm: UseCobrancaSimplesReturn): string {
  return vm.recorte === "todas" ? "P2 a P12" : `só a P${vm.recorte}`;
}

function hojeLocalISO(): string {
  const hoje = new Date();
  const ano = hoje.getFullYear();
  const mes = String(hoje.getMonth() + 1).padStart(2, "0");
  const dia = String(hoje.getDate()).padStart(2, "0");
  return `${ano}-${mes}-${dia}`;
}

function DialogConfirmarRecebimento({
  parcela,
  clienteNome,
  vm,
  onFechar,
}: {
  parcela: Parcela | null;
  clienteNome?: string;
  vm: UseCobrancaSimplesReturn;
  onFechar: () => void;
}) {
  const [dataRecebimento, setDataRecebimento] = useState(hojeLocalISO());
  const aberta = parcela !== null;
  const pagando = parcela !== null && vm.pagandoId === parcela.id;

  return (
    <Dialog
      open={aberta}
      onOpenChange={(aberto) => {
        if (!aberto) onFechar();
      }}
    >
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>
            Receber P{parcela?.numero_parcela}
            {clienteNome ? ` · ${clienteNome}` : ""}
          </DialogTitle>
          <DialogDescription>
            Valor {parcela ? formataMoeda(parcela.valor) : ""} · confirme a data do recebimento.
            {parcela && parcela.status === "AGUARDANDO" && parcela.data_vencimento > dataRecebimento
              ? ` Esta parcela vence em ${formataData(parcela.data_vencimento)}: será registrada como paga antecipada.`
              : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1.5">
          <label htmlFor="data-recebimento" className="text-xs font-semibold text-foreground">
            Data do recebimento
          </label>
          <Input
            id="data-recebimento"
            type="date"
            value={dataRecebimento}
            onChange={(evento) => setDataRecebimento(evento.target.value)}
            className="min-h-11"
          />
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onFechar} disabled={pagando}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={!parcela || !dataRecebimento || pagando}
            onClick={() => {
              if (!parcela) return;
              vm.pagar(parcela, dataRecebimento);
              onFechar();
            }}
          >
            {pagando ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            Confirmar recebimento
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function maiorAtrasoDe(parcelas: Parcela[]): number {
  const atrasadas = parcelas.filter((p) => p.status === "ATRASADA");
  return atrasadas.length ? Math.max(...atrasadas.map(diasAtrasoDe)) : 0;
}

function CabecalhoFicha({ cliente }: { cliente: ClienteCarteira }) {
  return (
    <div className="flex items-start gap-3">
      <Avatar nome={cliente.nome} seed={cliente.id_lead} grande />
      <div className="min-w-0">
        <h2 className="text-balance text-lg font-bold leading-tight">{cliente.nome}</h2>
        <p className="mt-0.5 text-xs text-foreground-muted">{cliente.telefone}</p>
      </div>
    </div>
  );
}

function JornadaPlano({
  cliente,
  vm,
  parcelas,
}: {
  cliente: ClienteCarteira;
  vm: UseCobrancaSimplesReturn;
  parcelas: Parcela[];
}) {
  const pagas = parcelas.filter((p) => p.status === "PAGA").length;
  const vencidas = parcelas.filter((p) => p.status === "ATRASADA").length;
  const aVencer = parcelas.filter((p) => p.status === "AGUARDANDO").length;
  return (
    <div className="mt-6">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-semibold">Parcelas do plano</h3>
        <span className="text-xs text-foreground-muted">
          {pagas} de {parcelas.length} pagas
        </span>
      </div>
      <div
        role="progressbar"
        aria-label={`${pagas} pagas, ${vencidas} vencidas e ${aVencer} a vencer, de P2 a P12`}
        aria-valuemin={0}
        aria-valuemax={parcelas.length}
        aria-valuenow={pagas}
        className="mt-2 flex gap-[3px]"
      >
        {parcelas.map((parcela, indice) => {
          const noEscopo = vm.recorte === "todas" || parcela.numero_parcela === vm.recorte;
          const cor =
            parcela.status === "PAGA"
              ? "bg-success"
              : parcela.status === "ATRASADA"
                ? "bg-destructive"
                : parcela.status === "CANCELADA" || parcela.status === "ABORTADA"
                  ? "bg-border/70"
                  : "bg-secondary";
          return (
            <span
              key={parcela.id}
              aria-hidden="true"
              className={cn("h-2 flex-1 rounded-full", cor, !noEscopo && "opacity-30")}
              style={{ animationDelay: `${indice * 22}ms` }}
            />
          );
        })}
      </div>
      <div className="mt-2 flex gap-4 text-xs text-foreground-muted" aria-hidden="true">
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block size-1.5 rounded-full bg-success" /> paga
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block size-1.5 rounded-full bg-destructive" /> vencida
        </span>
        <span className="inline-flex items-center gap-1.5">
          <i className="inline-block size-1.5 rounded-full bg-secondary" /> a vencer
        </span>
      </div>
      <span className="sr-only">{cliente.nome}</span>
    </div>
  );
}

function LinhaCliente({
  cliente,
  vm,
  parcelas,
  onAbrir,
}: {
  cliente: ClienteCarteira;
  vm: UseCobrancaSimplesReturn;
  parcelas: Parcela[] | undefined;
  onAbrir: (idLead: string) => void;
}) {
  const selecionado = vm.selecionado?.id_lead === cliente.id_lead;
  const atrasadas = (parcelas ?? []).filter((p) => p.status === "ATRASADA");
  const maior = atrasadas.length ? Math.max(...atrasadas.map(diasAtrasoDe)) : 0;
  const cobrarPrimeiro = maior > 45;
  const semContato = !vm.contatadoHoje(cliente.id_lead);
  const frase = cliente.estado === "em_atraso" ? (maior ? (maior <= 7 ? `venceu há ${maior} dia${maior > 1 ? "s" : ""}` : `devendo há ${maior} dias`) : "venceu hoje") : "em dia";

  return (
    <li>
      <button
        type="button"
        aria-current={selecionado || undefined}
        onClick={() => onAbrir(cliente.id_lead)}
        className={cn(
          "flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors hover:bg-muted",
          selecionado && "bg-success/10 shadow-[inset_0_0_0_1px_var(--success)]",
        )}
      >
        <Avatar nome={cliente.nome} seed={cliente.id_lead} />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{cliente.nome}</span>
          <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-foreground-muted">
            <span>{frase}</span>
            {cobrarPrimeiro ? (
              <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] font-bold text-destructive">
                cobrar primeiro
              </span>
            ) : null}
            {semContato && cliente.estado === "em_atraso" ? (
              <span className="rounded bg-warning/15 px-1.5 py-0.5 text-[10px] font-bold text-warning">
                sem contato
              </span>
            ) : null}
          </span>
        </span>
        <span className="shrink-0 text-right">
          {cliente.valorEmRisco > 0 ? (
            <>
              <span className="block font-bold tabular-nums text-destructive">
                {formataMoeda(cliente.valorEmRisco)}
              </span>
              <span className="block text-xs text-foreground-muted">
                {cliente.quantidadeAtrasadas} parcela{cliente.quantidadeAtrasadas !== 1 ? "s" : ""}
              </span>
            </>
          ) : (
            <span className="rounded-full border border-success/30 bg-success/10 px-2 py-0.5 text-xs font-semibold text-success">
              em dia
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

function FichaCliente({ vm }: { vm: UseCobrancaSimplesReturn }) {
  const cliente = vm.selecionado;
  const parcelas = vm.parcelasSelecionado;
  const vencidas = vm.vencidasSelecionado;
  const totalVencido = vencidas.reduce((soma, p) => soma + p.valor, 0);
  const maior = maiorAtrasoDe(vencidas);
  const escopo = rotuloEscopo(vm);
  const parcelaNota =
    [...parcelas].reverse().find((p) => p.observacao_cobranca?.trim()) ??
    parcelas[parcelas.length - 1];
  const fila = vm.clientes;
  const indice = fila.findIndex((c) => c.id_lead === cliente?.id_lead);
  const [verTodas, setVerTodas] = useState(false);
  const [parcelaConfirmacao, setParcelaConfirmacao] = useState<Parcela | null>(null);

  if (!cliente) {
    return (
      <div className="p-6 text-center text-foreground-muted">
        <p className="font-semibold text-foreground">Nenhum cliente devendo nestas parcelas</p>
        <p className="mt-1 text-sm">Todas as parcelas escolhidas estão pagas.</p>
      </div>
    );
  }

  const linhas = verTodas || escopo === "P2 a P12" ? parcelas : parcelas.filter((p) => p.numero_parcela === vm.recorte || p.status === "PAGA");

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-border px-5 py-4">
        <CabecalhoFicha cliente={cliente} />
        <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-foreground-muted">
          Saldo em atraso · {escopo}
        </p>
        <p className="mt-1 text-3xl font-extrabold tabular-nums text-destructive">
          {vencidas.length ? formataMoeda(totalVencido) : "Em dia"}
        </p>
        <p className="mt-1 text-sm text-foreground-muted">
          {vencidas.length
            ? `${vencidas.length} parcela${vencidas.length !== 1 ? "s" : ""} vencida${vencidas.length !== 1 ? "s" : ""} em ${escopo}${maior ? ` · maior atraso: ${maior} dias` : ""}`
            : "Nenhuma parcela vencida na seleção atual."}
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <div className="grid gap-2">
          <Button asChild variant="success" className="w-full" disabled={!vencidas.length}>
            <a
              href={vm.waLinkDe(cliente)}
              target="_blank"
              rel="noreferrer"
              onClick={() => {
                const primeira = vencidas[0];
                if (primeira) vm.registrarContato(cliente, primeira);
              }}
            >
              <MessageCircle className="size-4" aria-hidden="true" />
              Cobrar no WhatsApp
            </a>
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={() => vm.copiarTelefone(cliente)}>
              <Phone className="size-4" aria-hidden="true" />
              Copiar telefone
            </Button>
            <Button onClick={vm.abrirFoco} disabled={!vencidas.length}>
              Cobrar um de cada vez
            </Button>
          </div>
          {indice >= 0 ? (
            <div className="flex items-center justify-between gap-2">
              <Button
                variant="ghost"
                size="sm"
                disabled={indice <= 0}
                onClick={() => vm.selecionar(fila[indice - 1].id_lead)}
              >
                ← Anterior
              </Button>
              <span className="text-xs tabular-nums text-foreground-muted">
                {indice + 1} de {fila.length}
              </span>
              <Button
                variant="ghost"
                size="sm"
                disabled={indice >= fila.length - 1}
                onClick={() => vm.selecionar(fila[indice + 1].id_lead)}
              >
                Próximo →
              </Button>
            </div>
          ) : null}
        </div>

        {parcelaNota ? (
          <div className="mt-5">
            <NotaCobranca
              key={`${cliente.id_lead}-${parcelaNota.id}`}
              parcela={parcelaNota}
              podeEditar
              onSalvar={(observacao) => vm.salvarNota(parcelaNota, observacao)}
            />
          </div>
        ) : null}

        <JornadaPlano cliente={cliente} vm={vm} parcelas={parcelas} />

        <div className="mt-4 flex items-center justify-between">
          <h3 className="font-semibold">Fatura — {escopo}</h3>
          {escopo !== "P2 a P12" ? (
            <Button variant="ghost" size="sm" onClick={() => setVerTodas((atual) => !atual)}>
              {verTodas ? "Ver só a selecionada" : "Ver plano completo"}
            </Button>
          ) : null}
        </div>

        {vm.carregandoParcelas ? (
          <p className="mt-4 flex items-center gap-2 text-sm text-foreground-muted">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Carregando parcelas…
          </p>
        ) : (
          <ul className="mt-2 divide-y divide-border border-t border-border">
            {linhas.map((parcela) => {
              const info = ROTULOS_STATUS[parcela.status];
              const noEscopo = vm.recorte === "todas" || parcela.numero_parcela === vm.recorte;
              const dias = parcela.status === "ATRASADA" ? diasAtrasoDe(parcela) : 0;
              return (
                <li
                  key={parcela.id}
                  className={cn(
                    "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5",
                    parcela.status === "ATRASADA" && "bg-destructive/5",
                    !noEscopo && "opacity-40",
                  )}
                >
                  <div className="min-w-0">
                    <span className="font-semibold">Parcela P{parcela.numero_parcela}</span>
                    <span className="block text-xs text-foreground-muted">
                      {parcela.status === "PAGA" && parcela.data_pagamento
                        ? `paga em ${formataData(parcela.data_pagamento)}`
                        : `vencimento ${formataData(parcela.data_vencimento)}`}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold tabular-nums">{formataMoeda(parcela.valor)}</span>
                    <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", info.classeBadge)}>
                      {parcela.status === "ATRASADA" && dias
                        ? `vencida há ${dias} dia${dias > 1 ? "s" : ""}`
                        : info.rotulo}
                    </span>
                    {(parcela.status === "ATRASADA" || parcela.status === "AGUARDANDO") && noEscopo ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-success hover:text-success"
                        disabled={vm.pagandoId === parcela.id}
                        onClick={() => setParcelaConfirmacao(parcela)}
                      >
                        {vm.pagandoId === parcela.id ? (
                          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                        ) : null}
                        Receber
                      </Button>
                    ) : null}
                    {parcela.status === "PAGA" && noEscopo ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        disabled={vm.pagandoId === parcela.id}
                        onClick={() => void vm.desfazerPagamento(parcela.id)}
                      >
                        {vm.pagandoId === parcela.id ? (
                          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                        ) : null}
                        Desfazer pagamento
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <DialogConfirmarRecebimento
        parcela={parcelaConfirmacao}
        clienteNome={cliente.nome}
        vm={vm}
        onFechar={() => setParcelaConfirmacao(null)}
      />
    </div>
  );
}

function ModoFoco({ vm }: { vm: UseCobrancaSimplesReturn }) {
  const [parcelaConfirmacao, setParcelaConfirmacao] = useState<Parcela | null>(null);
  const cliente = vm.filaFoco[vm.indiceFoco] as ClienteCarteira | undefined;
  if (!vm.focoAberto || !cliente) return null;

  const parcelas = vm.parcelasDeCliente(cliente.id_lead);
  const vencidas = parcelas.filter((p) => p.status === "ATRASADA");
  const primeira = vencidas[0];
  const total = vencidas.reduce((soma, p) => soma + p.valor, 0);
  const resolvido = !vm.carregandoParcelas && !primeira;
  const parcelaNota =
    [...parcelas].reverse().find((p) => p.observacao_cobranca?.trim()) ??
    parcelas[parcelas.length - 1];

  return (
    <dialog
      open
      className="fixed inset-0 z-[80] m-0 h-full w-full max-w-none overflow-y-auto bg-overlay p-4"
      aria-label="Modo foco de cobrança"
      onClick={vm.fecharFoco}
    >
      <div
        className="mx-auto my-8 w-full max-w-xl rounded-2xl border border-border bg-background-surface p-6 shadow-2xl"
        onClick={(evento) => evento.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-semibold text-foreground-muted">
            Cliente {Math.min(vm.indiceFoco + 1, vm.filaFoco.length)} de {vm.filaFoco.length}
          </p>
          <button
            type="button"
            onClick={vm.fecharFoco}
            className="rounded-lg p-1 text-foreground-muted transition-colors hover:bg-muted hover:text-foreground"
            aria-label="Sair do modo foco"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-all duration-700"
            style={{
              width: `${(Math.min(vm.indiceFoco, Math.max(vm.filaFoco.length, 1)) / Math.max(vm.filaFoco.length, 1)) * 100}%`,
            }}
          />
        </div>

        <div className="mt-6">
          <CabecalhoFicha cliente={cliente} />
          <p className="mt-3 text-2xl font-bold tabular-nums text-destructive">
            {formataMoeda(total)}
            <span className="ml-2 text-sm font-normal text-foreground-muted">
              em {vencidas.length} {vencidas.length === 1 ? "parcela vencida" : "parcelas vencidas"}
            </span>
          </p>

          {vm.carregandoParcelas ? (
            <p className="mt-5 flex items-center gap-2 py-6 text-sm text-foreground-muted">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Carregando parcelas do cliente…
            </p>
          ) : resolvido ? (
            <p className="mt-5 text-center text-sm font-bold text-success">
              {cliente.nome.split(" ")[0]} está em dia
            </p>
          ) : primeira ? (
            <div className="mt-5 grid gap-2">
              <Button asChild variant="success" className="w-full">
                <a
                  href={vm.waLinkDe(cliente, primeira)}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => vm.registrarContato(cliente, primeira)}
                >
                  <MessageCircle className="size-4" aria-hidden="true" />
                  Cobrar no WhatsApp
                </a>
              </Button>
              <Button variant="outline" className="w-full" onClick={() => vm.copiarTelefone(cliente)}>
                <Phone className="size-4" aria-hidden="true" />
                Copiar telefone
              </Button>
              <Button
                className="w-full"
                disabled={vm.pagandoId === primeira.id}
                onClick={() => setParcelaConfirmacao(primeira)}
              >
                {vm.pagandoId === primeira.id ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                ) : null}
                Confirmar pagamento da P{primeira.numero_parcela}
              </Button>
            </div>
          ) : null}

          {parcelaNota ? (
            <div className="mt-5">
              <NotaCobranca
                key={`${cliente.id_lead}-${parcelaNota.id}`}
                parcela={parcelaNota}
                podeEditar
                onSalvar={(observacao) => vm.salvarNota(parcelaNota, observacao)}
              />
            </div>
          ) : null}

          <div className="mt-6 flex items-center justify-between gap-2">
            <Button
              variant="outline"
              disabled={vm.indiceFoco <= 0}
              onClick={() => vm.irParaFoco(vm.indiceFoco - 1)}
            >
              ← Anterior
            </Button>
            {resolvido ? (
              <Button onClick={() => vm.irParaFoco(vm.indiceFoco + 1)}>Próximo cliente</Button>
            ) : (
              <Button variant="ghost" onClick={() => vm.irParaFoco(vm.indiceFoco + 1)}>
                Pular →
              </Button>
            )}
          </div>
        </div>
      </div>
      <DialogConfirmarRecebimento
        parcela={parcelaConfirmacao}
        clienteNome={cliente.nome}
        vm={vm}
        onFechar={() => setParcelaConfirmacao(null)}
      />
    </dialog>
  );
}

const CHIPS_SITUACAO: Array<{ valor: SituacaoFiltro; rotulo: string }> = [
  { valor: "todos", rotulo: "Todos devendo" },
  { valor: "em_atraso", rotulo: "Em atraso" },
  { valor: "em_dia", rotulo: "Em dia" },
];

const CHIPS_TEMPO: Array<{ valor: TempoFiltro; rotulo: string }> = [
  { valor: "qualquer", rotulo: "Qualquer tempo" },
  { valor: "atraso_longo", rotulo: "Devendo há muito tempo" },
  { valor: "a_vencer_proximo", rotulo: "A vencer nos próximos 7 dias" },
];

export function ModuloRecebimentos() {
  const vm = useCobrancaSimples();
  const escopo = rotuloEscopo(vm);
  const [fichaAberta, setFichaAberta] = useState(false);
  const resumoEscopo = useMemo(
    () => (vm.recorte === "todas" ? "as 11 juntas" : `${vm.quantidadeDevendo} devendo em ${escopo}`),
    [escopo, vm.quantidadeDevendo, vm.recorte],
  );

  return (
    <section className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight">Recebimentos</h1>
          <p className="mt-1 text-sm text-foreground-muted">
            Cobrança das parcelas {escopo} · escolha um cliente
          </p>
        </div>
        <dl className="grid grid-cols-[1.25fr_1fr_1fr] items-end">
          <div className="pr-5">
            <dd className="text-[28px] font-extrabold leading-none tabular-nums text-destructive">
              {formataMoeda(vm.faltaReceber)}
            </dd>
            <dt className="mt-1.5 flex items-center gap-1.5 text-xs text-foreground-muted">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-destructive" />
              falta receber
            </dt>
          </div>
          <div className="border-l border-border px-5">
            <dd className="text-2xl font-extrabold leading-none tabular-nums">{vm.quantidadeDevendo}</dd>
            <dt className="mt-1.5 text-xs text-foreground-muted">clientes devendo</dt>
          </div>
          <div className="border-l border-border pl-5">
            <dd className="text-2xl font-extrabold leading-none tabular-nums text-warning">{vm.semContatoHoje}</dd>
            <dt className="mt-1.5 text-xs text-foreground-muted">sem contato hoje</dt>
          </div>
        </dl>
      </header>

      <div className="flex flex-wrap items-center gap-3 border-b border-border py-3">
        <div>
          <p className="text-sm font-bold leading-tight">Parcelas para cobrar</p>
          <p className="text-xs text-foreground-muted">P1 fica fora</p>
        </div>
        <div
          role="group"
          aria-label="Escolher as parcelas de P2 a P12 para cobrar"
          className="relative flex flex-1 items-center gap-1.5 overflow-x-auto py-0.5"
        >
          <span aria-hidden="true" className="absolute inset-x-3 top-1/2 h-0.5 -translate-y-1/2 rounded-full bg-border" />
          <button
            type="button"
            aria-pressed={vm.recorte === "todas"}
            aria-label="Cobrar todas as parcelas de P2 a P12"
            onClick={() => vm.setRecorte("todas")}
            className={cn(
              "relative z-10 shrink-0 rounded-lg border px-3 py-2 text-sm font-bold",
              vm.recorte === "todas"
                ? "border-success bg-success text-success-foreground"
                : "border-border-strong bg-background-surface hover:border-success hover:text-success",
            )}
          >
            P2 a P12
          </button>
          {TODAS_AS_PARCELAS.map((numero) => (
            <button
              key={numero}
              type="button"
              aria-pressed={vm.recorte === numero}
              aria-label={`Cobrar só a parcela P${numero}`}
              onClick={() => vm.setRecorte(numero)}
              className={cn(
                "relative z-10 shrink-0 rounded-lg border px-2.5 py-2 text-sm font-bold tabular-nums",
                vm.recorte === numero
                  ? "border-info bg-info text-info-foreground"
                  : "border-border-strong bg-background-surface hover:border-success hover:text-success",
              )}
            >
              P{numero}
            </button>
          ))}
        </div>
        <span className="text-xs tabular-nums text-foreground-muted" aria-live="polite">
          {resumoEscopo}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2 py-3">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-foreground-muted" aria-hidden="true" />
          <Input
            type="search"
            value={vm.busca}
            onChange={(evento) => vm.setBusca(evento.target.value)}
            placeholder="Buscar nome ou telefone…"
            aria-label="Buscar nome ou telefone"
            className="pl-9"
          />
        </div>
        <div className="flex gap-1.5" role="group" aria-label="Filtrar por situação do cliente">
          {CHIPS_SITUACAO.map((chip) => (
            <button
              key={chip.valor}
              type="button"
              aria-pressed={vm.situacao === chip.valor}
              onClick={() => vm.setSituacao(chip.valor)}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1.5 text-[13px] font-semibold",
                vm.situacao === chip.valor
                  ? "border-info bg-info text-info-foreground"
                  : "border-border-strong hover:border-success hover:text-success",
              )}
            >
              {chip.rotulo}
            </button>
          ))}
        </div>
        <div className="flex gap-1.5" role="group" aria-label="Filtrar por tempo">
          {CHIPS_TEMPO.map((chip) => (
            <button
              key={chip.valor}
              type="button"
              aria-pressed={vm.tempo === chip.valor}
              onClick={() => vm.setTempo(chip.valor)}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1.5 text-[13px] font-semibold",
                vm.tempo === chip.valor
                  ? "border-info bg-info text-info-foreground"
                  : "border-border-strong hover:border-success hover:text-success",
              )}
            >
              {chip.rotulo}
            </button>
          ))}
        </div>
      </div>

      <InlineStatusAlert variant="error" message={vm.erro} />

      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[minmax(320px,5fr)_minmax(0,7fr)]">
        <section aria-label="Clientes devendo" className="flex max-h-[85dvh] min-h-0 flex-col rounded-2xl border border-border bg-background-elevated">
          <div className="border-b border-border px-4 py-3">
            <h2 className="font-bold">Clientes devendo ({vm.clientes.length})</h2>
            <p className="text-xs text-foreground-muted">Maior dívida primeiro · toque para abrir a ficha</p>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {vm.carregando ? (
              <p className="flex items-center gap-2 p-4 text-sm text-foreground-muted">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Carregando clientes…
              </p>
            ) : vm.clientes.length === 0 ? (
              <p className="p-4 text-sm text-foreground-muted">
                Ninguém devendo nestas parcelas. Todas as parcelas escolhidas estão pagas.
              </p>
            ) : (
              <ul className="space-y-1">
                {vm.clientes.map((cliente) => (
                  <LinhaCliente
                    key={cliente.id_lead}
                    cliente={cliente}
                    vm={vm}
                    parcelas={vm.parcelasDeCliente(cliente.id_lead)}
                    onAbrir={(idLead) => {
                      vm.selecionar(idLead);
                      setFichaAberta(true);
                    }}
                  />
                ))}
              </ul>
            )}
          </div>
        </section>

        <aside aria-label="Ficha do cliente" className="hidden max-h-[85dvh] min-h-0 overflow-hidden rounded-2xl border border-border bg-background-elevated lg:block">
          <FichaCliente vm={vm} />
        </aside>
      </div>

      {fichaAberta && vm.selecionado ? (
        <>
          <button
            type="button"
            aria-label="Fechar ficha"
            className="fixed inset-0 z-40 bg-overlay lg:hidden"
            onClick={() => setFichaAberta(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Ficha de ${vm.selecionado.nome}`}
            className="fixed inset-x-0 bottom-0 top-auto z-50 max-h-[88dvh] rounded-t-3xl border-t border-border bg-background-elevated shadow-xl lg:hidden"
          >
            <span aria-hidden="true" className="mx-auto mt-2 block h-1 w-10 rounded-full bg-border-strong" />
            <div className="flex items-center justify-between px-5 pt-2">
              <span className="text-sm font-semibold text-foreground-muted">Ficha do cliente</span>
              <Button variant="ghost" size="icon" onClick={() => setFichaAberta(false)} aria-label="Fechar ficha">
                <X className="size-5" aria-hidden="true" />
              </Button>
            </div>
            <div className="max-h-[calc(88dvh-4rem)] overflow-y-auto">
              <FichaCliente vm={vm} />
            </div>
          </div>
        </>
      ) : null}

      <ModoFoco vm={vm} />
    </section>
  );
}
