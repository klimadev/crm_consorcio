"use client";

import { Fragment, useState } from "react";
import {
  AlertTriangle,
  CalendarCheck2,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Loader2,
  MessageCircle,
  Phone,
  RefreshCw,
  SearchX,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
import type { ClienteInadimplencia, IndicadorCobranca, ParcelaCobranca } from "@/lib/api/recebimentos";
import { normalizarTelefoneParaWhatsapp } from "@/lib/phone";
import { aplicaMascaraTelefoneBr, cn, formataData } from "@/lib/utils";
import type { UseRecebimentos2Return } from "../types";
import { ReguaPlano } from "./regua-plano";

function formatarCompetencia(competencia: string) {
  if (!competencia) return "—";
  const formatado = new Intl.DateTimeFormat("pt-BR", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${competencia}-02T12:00:00Z`)).replaceAll(".", "");
  return `${formatado.charAt(0).toUpperCase()}${formatado.slice(1)}`;
}

function descreverPrazo(parcela: ParcelaCobranca) {
  if (parcela.status === "AGUARDANDO") {
    if (parcela.dias === 0) return "Vence hoje";
    return parcela.dias === 1 ? "Vence amanhã" : `Em ${parcela.dias} dias`;
  }
  return parcela.dias === 1 ? "Há 1 dia" : `Há ${parcela.dias} dias`;
}

function Indicador({ indicador }: { indicador: IndicadorCobranca }) {
  if (indicador === "a_vencer") {
    return <Badge variant="warning"><CalendarCheck2 className="h-3.5 w-3.5" aria-hidden="true" /> A vencer</Badge>;
  }
  return (
    <Badge variant="outline" className="border-orange/30 bg-orange/10 text-orange">
      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
      {indicador === "duas_em_aberto" ? "2+ em aberto" : "Em atraso"}
    </Badge>
  );
}

function hojeLocalISO(): string {
  const hoje = new Date();
  const ano = hoje.getFullYear();
  const mes = String(hoje.getMonth() + 1).padStart(2, "0");
  const dia = String(hoje.getDate()).padStart(2, "0");
  return `${ano}-${mes}-${dia}`;
}

/** Botão Receber + modal de confirmação (data de hoje por padrão). Vale para
 *  parcela vencida e também para a vencer (pagamento antecipado). */
function BotaoReceber({ parcela, vm }: { parcela: ParcelaCobranca; vm: UseRecebimentos2Return }) {
  const [aberto, setAberto] = useState(false);
  const [dataRecebimento, setDataRecebimento] = useState(hojeLocalISO());
  const pagando = vm.pagandoId === parcela.id_parcela;
  const antecipado =
    parcela.status === "AGUARDANDO" && parcela.data_vencimento > dataRecebimento;

  const confirmar = async () => {
    const ok = await vm.pagarParcela(parcela.id_parcela, dataRecebimento);
    if (ok) setAberto(false);
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="min-h-11 cursor-pointer border-success/40 text-success hover:bg-success/10 hover:text-success"
        disabled={pagando}
        onClick={() => {
          setDataRecebimento(hojeLocalISO());
          setAberto(true);
        }}
      >
        {pagando ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : (
          <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
        )}
        Receber
      </Button>

      <Dialog open={aberto} onOpenChange={(valor) => { if (!valor && !pagando) setAberto(false); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              Receber P{String(parcela.numero_parcela).padStart(2, "0")} · {parcela.nome}
            </DialogTitle>
            <DialogDescription>
              Vencimento em {formataData(parcela.data_vencimento)} · confirme a data do recebimento.
              {antecipado ? " Será registrada como paga antecipada." : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <label htmlFor={`data-recebimento-${parcela.id_parcela}`} className="text-xs font-semibold text-foreground">
              Data do recebimento
            </label>
            <Input
              id={`data-recebimento-${parcela.id_parcela}`}
              type="date"
              value={dataRecebimento}
              onChange={(evento) => setDataRecebimento(evento.target.value)}
              className="min-h-11"
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAberto(false)} disabled={pagando}>
              Cancelar
            </Button>
            <Button type="button" disabled={!dataRecebimento || pagando} onClick={() => void confirmar()}>
              {pagando ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              Confirmar recebimento
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function AcoesContato({ nome, telefone, vm }: { nome: string; telefone: string; vm: UseRecebimentos2Return }) {
  const normalizacao = normalizarTelefoneParaWhatsapp(telefone);
  return (
    <div className="flex shrink-0 items-center gap-1">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="h-11 w-11 cursor-pointer"
        onClick={() => vm.copiarTelefone(telefone)}
        aria-label={`Copiar telefone de ${nome}`}
        title="Copiar telefone"
      >
        <Copy className="h-4 w-4" aria-hidden="true" />
      </Button>
      {normalizacao.waNumber ? (
        <Button asChild variant="outline" size="sm" className="min-h-11 cursor-pointer">
          <a
            href={`https://wa.me/${normalizacao.waNumber}`}
            target="_blank"
            rel="noreferrer"
            aria-label={`Abrir WhatsApp de ${nome}`}
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" /> WhatsApp
          </a>
        </Button>
      ) : (
        <Button type="button" variant="outline" size="sm" className="min-h-11" disabled title="Telefone inválido para WhatsApp">
          <MessageCircle className="h-4 w-4" aria-hidden="true" /> WhatsApp
        </Button>
      )}
    </div>
  );
}

function BotaoPlano({ idLead, vm, className }: { idLead: string; vm: UseRecebimentos2Return; className?: string }) {
  const aberto = vm.expandido === idLead;
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={cn("min-h-11 cursor-pointer", className)}
      onClick={() => void vm.alternarPlano(idLead)}
      aria-expanded={aberto}
      aria-controls={`plano-${idLead}`}
    >
      {aberto ? "Ocultar régua" : "Ver régua P2–P12"}
      <ChevronDown className={cn("h-4 w-4 transition-transform duration-200", aberto && "rotate-180")} aria-hidden="true" />
    </Button>
  );
}

function DetalhePlano({ idLead, vm }: { idLead: string; vm: UseRecebimentos2Return }) {
  return (
    <div id={`plano-${idLead}`} className="rounded-xl border border-border bg-background-elevated p-3 sm:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-foreground">Régua do plano</h3>
          <p className="mt-0.5 text-[11px] text-foreground-muted">Somente P2–P12 entram nesta cobrança.</p>
        </div>
        <span className="text-[11px] text-foreground-muted">Passe o cursor ou use o leitor de tela para ver o vencimento.</span>
      </div>
      <ReguaPlano
        parcelas={vm.parcelasDoLead[idLead] ?? []}
        carregando={vm.planosCarregando.includes(idLead)}
        selecionada={vm.numeroParcela}
        onSelecionar={vm.setNumeroParcela}
      />
    </div>
  );
}

function TabelaParcelas({ vm }: { vm: UseRecebimentos2Return }) {
  return (
    <div className="hidden overflow-x-auto xl:block">
      <table className="w-full min-w-[1060px] border-collapse text-left">
        <caption className="sr-only">Parcelas da fila de cobrança selecionada</caption>
        <thead>
          <tr className="border-b border-border bg-background-elevated text-[11px] uppercase tracking-[0.08em] text-foreground-muted">
            <th scope="col" className="px-5 py-3 font-semibold">Cliente e contato</th>
            <th scope="col" className="px-3 py-3 font-semibold">Parcela</th>
            <th scope="col" className="px-3 py-3 font-semibold">Referência</th>
            <th scope="col" className="px-3 py-3 font-semibold">Vencimento</th>
            <th scope="col" className="px-3 py-3 font-semibold">Situação</th>
            <th scope="col" className="px-5 py-3 text-right font-semibold">Ações</th>
          </tr>
        </thead>
        <tbody>
          {vm.itensAberto.map((parcela) => {
            const aberto = vm.expandido === parcela.id_lead;
            return (
              <Fragment key={parcela.id_parcela}>
                <tr className="border-b border-border transition-colors last:border-b-0 hover:bg-muted/30">
                  <td className="max-w-[290px] px-5 py-4">
                    <p className="break-words text-sm font-semibold text-foreground">{parcela.nome}</p>
                    <p className="mt-1 flex items-center gap-1.5 text-xs text-foreground-muted">
                      <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {aplicaMascaraTelefoneBr(parcela.telefone)}
                    </p>
                  </td>
                  <td className="px-3 py-4">
                    <span className="text-base font-bold tabular-nums text-foreground">P{String(parcela.numero_parcela).padStart(2, "0")}</span>
                    <span className="ml-1 text-xs text-foreground-muted">/ {parcela.quantidade_total}</span>
                  </td>
                  <td className="px-3 py-4 text-sm text-foreground-muted">{formatarCompetencia(parcela.mes_referencia)}</td>
                  <td className="px-3 py-4">
                    <time dateTime={parcela.data_vencimento} className="block text-sm font-semibold tabular-nums text-foreground">
                      {formataData(parcela.data_vencimento)}
                    </time>
                    <span className={cn("mt-1 block text-xs", parcela.status === "ATRASADA" ? "text-orange" : "text-foreground-muted")}>
                      {descreverPrazo(parcela)}
                    </span>
                  </td>
                  <td className="px-3 py-4"><Indicador indicador={parcela.indicador} /></td>
                  <td className="px-5 py-4">
                    <div className="flex items-center justify-end gap-1">
                      <AcoesContato nome={parcela.nome} telefone={parcela.telefone} vm={vm} />
                      <BotaoReceber parcela={parcela} vm={vm} />
                      <BotaoPlano idLead={parcela.id_lead} vm={vm} />
                    </div>
                  </td>
                </tr>
                {aberto ? (
                  <tr className="border-b border-border">
                    <td colSpan={6} className="bg-background-surface px-5 py-4">
                      <DetalhePlano idLead={parcela.id_lead} vm={vm} />
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CartoesParcelas({ vm }: { vm: UseRecebimentos2Return }) {
  return (
    <div className="space-y-3 p-3 xl:hidden">
      {vm.itensAberto.map((parcela) => (
        <article key={parcela.id_parcela} className="rounded-xl border border-border bg-background-surface p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="break-words text-sm font-semibold text-foreground">{parcela.nome}</h3>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-foreground-muted">
                <Phone className="h-3.5 w-3.5" aria-hidden="true" /> {aplicaMascaraTelefoneBr(parcela.telefone)}
              </p>
            </div>
            <Indicador indicador={parcela.indicador} />
          </div>

          <dl className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-background-elevated p-3">
            <div>
              <dt className="text-[10px] uppercase tracking-wide text-foreground-muted">Parcela</dt>
              <dd className="mt-1 text-sm font-bold tabular-nums text-foreground">P{String(parcela.numero_parcela).padStart(2, "0")} <span className="text-xs font-normal text-foreground-muted">/ {parcela.quantidade_total}</span></dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase tracking-wide text-foreground-muted">Referência</dt>
              <dd className="mt-1 text-sm font-semibold text-foreground">{formatarCompetencia(parcela.mes_referencia)}</dd>
            </div>
            <div>
              <dt className="text-[10px] uppercase tracking-wide text-foreground-muted">Vencimento</dt>
              <dd className="mt-1 text-sm font-semibold tabular-nums text-foreground">{formataData(parcela.data_vencimento)}</dd>
            </div>
          </dl>

          <div className="mt-2 flex items-center justify-between gap-2">
            <span className={cn("text-xs font-medium", parcela.status === "ATRASADA" ? "text-orange" : "text-foreground-muted")}>
              {descreverPrazo(parcela)}
            </span>
            <AcoesContato nome={parcela.nome} telefone={parcela.telefone} vm={vm} />
          </div>
          <div className="mt-2 flex gap-2">
            <BotaoReceber parcela={parcela} vm={vm} />
            <BotaoPlano idLead={parcela.id_lead} vm={vm} className="flex-1 border border-border" />
          </div>
          {vm.expandido === parcela.id_lead ? <div className="mt-3"><DetalhePlano idLead={parcela.id_lead} vm={vm} /></div> : null}
        </article>
      ))}
    </div>
  );
}

function ClienteInadimplente({ cliente, vm }: { cliente: ClienteInadimplencia; vm: UseRecebimentos2Return }) {
  return (
    <article className="overflow-hidden rounded-xl border border-border bg-background-surface">
      <div className="p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="break-words text-base font-semibold text-foreground">{cliente.nome}</h3>
              <Indicador indicador={cliente.indicador} />
            </div>
            <p className="mt-1.5 flex items-center gap-1.5 text-sm text-foreground-muted">
              <Phone className="h-4 w-4" aria-hidden="true" /> {aplicaMascaraTelefoneBr(cliente.telefone)}
            </p>
          </div>
          <AcoesContato nome={cliente.nome} telefone={cliente.telefone} vm={vm} />
        </div>

        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 rounded-xl border border-orange/20 bg-orange/5 px-4 py-3 text-sm">
          <span className="font-semibold text-orange">{cliente.quantidade_pendentes} {cliente.quantidade_pendentes === 1 ? "parcela pendente" : "parcelas pendentes"}</span>
          <span className="text-foreground-muted">Primeiro vencimento: <time dateTime={cliente.primeiro_vencimento} className="font-medium text-foreground">{formataData(cliente.primeiro_vencimento)}</time></span>
        </div>

        <ul className="mt-4 divide-y divide-border rounded-xl border border-border" aria-label={`Parcelas pendentes de ${cliente.nome}`}>
          {cliente.parcelas.map((parcela) => (
            <li key={parcela.id_parcela} className="grid grid-cols-[auto_1fr_auto] items-center gap-3 px-3 py-3 sm:grid-cols-[70px_1fr_130px_100px] sm:px-4">
              <span className="text-sm font-bold tabular-nums text-foreground">P{String(parcela.numero_parcela).padStart(2, "0")}</span>
              <span className="text-sm text-foreground-muted">{formatarCompetencia(parcela.mes_referencia)}</span>
              <time dateTime={parcela.data_vencimento} className="text-right text-sm font-semibold tabular-nums text-foreground sm:text-left">
                {formataData(parcela.data_vencimento)}
              </time>
              <span className="col-span-3 text-xs text-orange sm:col-span-1 sm:text-right">{descreverPrazo(parcela)}</span>
            </li>
          ))}
        </ul>

        <BotaoPlano idLead={cliente.id_lead} vm={vm} className="mt-3 w-full border border-border sm:w-auto" />
        {vm.expandido === cliente.id_lead ? <div className="mt-3"><DetalhePlano idLead={cliente.id_lead} vm={vm} /></div> : null}
      </div>
    </article>
  );
}

function Paginacao({ vm }: { vm: UseRecebimentos2Return }) {
  if (vm.totalItens === 0) return null;
  const inicio = (vm.pagina - 1) * vm.porPagina + 1;
  const fim = Math.min(vm.pagina * vm.porPagina, vm.totalItens);
  return (
    <nav className="flex flex-col gap-3 border-t border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between" aria-label="Paginação da fila">
      <p className="text-xs text-foreground-muted" aria-live="polite">
        {inicio}–{fim} de <strong className="font-semibold text-foreground">{vm.totalItens}</strong> {vm.aba === "inadimplencia" ? (vm.totalItens === 1 ? "cliente" : "clientes") : (vm.totalItens === 1 ? "parcela" : "parcelas")}
      </p>
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="sm" className="min-h-11 cursor-pointer" disabled={vm.pagina <= 1 || vm.carregando} onClick={() => vm.setPagina(vm.pagina - 1)}>
          <ChevronLeft className="h-4 w-4" aria-hidden="true" /> Anterior
        </Button>
        <span className="min-w-20 text-center text-xs font-medium tabular-nums text-foreground-muted">{vm.pagina} / {vm.totalPaginas}</span>
        <Button type="button" variant="outline" size="sm" className="min-h-11 cursor-pointer" disabled={vm.pagina >= vm.totalPaginas || vm.carregando} onClick={() => vm.setPagina(vm.pagina + 1)}>
          Próxima <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}

export function FilaCobranca({ vm }: { vm: UseRecebimentos2Return }) {
  if (vm.erro) {
    return (
      <section className="rounded-2xl border border-destructive/25 bg-destructive/5 p-5" role="alert">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-semibold text-foreground">A fila não foi carregada</h2>
            <p className="mt-1 text-sm text-foreground-muted">Seus filtros continuam salvos. Tente buscar os dados novamente.</p>
            <p className="mt-1 text-xs text-foreground-disabled">{vm.erro}</p>
            <Button type="button" variant="outline" size="sm" className="mt-4 min-h-11 cursor-pointer" onClick={() => void vm.recarregar()}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" /> Tentar novamente
            </Button>
          </div>
        </div>
      </section>
    );
  }

  if (vm.carregando) {
    return (
      <output className="block overflow-hidden rounded-2xl border border-border bg-background-surface p-5" aria-busy="true" aria-label="Carregando fila de cobrança">
        <span className="sr-only">Carregando fila de cobrança...</span>
        <div className="h-5 w-48 rounded bg-muted animate-shimmer" />
        <div className="mt-5 space-y-3">
          {Array.from({ length: 5 }, (_, indice) => <div key={indice} className="h-16 rounded-xl bg-muted animate-shimmer" />)}
        </div>
      </output>
    );
  }

  const vazio = vm.aba === "inadimplencia" ? vm.clientesInadimplencia.length === 0 : vm.itensAberto.length === 0;
  if (vazio) {
    const titulo = vm.temFiltrosAtivos
      ? "Nenhum resultado com estes filtros"
      : vm.aba === "a_vencer"
        ? "Nenhuma parcela a vencer"
        : vm.aba === "em_atraso"
          ? "Nenhuma parcela em atraso"
          : "Nenhum cliente inadimplente";
    return (
      <section className="flex flex-col items-center rounded-2xl border border-dashed border-border bg-background-surface px-6 py-12 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-background-elevated">
          {vm.temFiltrosAtivos ? <SearchX className="h-5 w-5 text-foreground-muted" aria-hidden="true" /> : vm.aba === "inadimplencia" ? <Users className="h-5 w-5 text-foreground-muted" aria-hidden="true" /> : <CheckCircle2 className="h-5 w-5 text-success" aria-hidden="true" />}
        </span>
        <h2 className="mt-4 text-base font-semibold text-foreground">{titulo}</h2>
        <p className="mt-1 max-w-md text-sm leading-6 text-foreground-muted">
          {vm.temFiltrosAtivos ? "Remova um filtro ou limpe todos para reabrir a fila completa." : "Novas parcelas P2–P12 aparecem aqui automaticamente quando entrarem nesta situação."}
        </p>
        {vm.temFiltrosAtivos ? <Button type="button" variant="outline" className="mt-4 min-h-11 cursor-pointer" onClick={vm.limparFiltros}>Limpar filtros</Button> : null}
      </section>
    );
  }

  return (
    <section id="painel-cobranca" className="overflow-hidden rounded-2xl border border-border bg-background-surface" aria-label={vm.aba === "inadimplencia" ? "Clientes inadimplentes" : "Parcelas da fila de cobrança"}>
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-5">
        <div>
          <h2 className="text-sm font-semibold text-foreground">{vm.aba === "inadimplencia" ? "Clientes para regularização" : "Parcelas em ordem de prioridade"}</h2>
          <p className="mt-0.5 text-xs text-foreground-muted">
            {vm.aba === "a_vencer" ? "Vencimento mais próximo primeiro." : vm.aba === "em_atraso" ? "Maior tempo de atraso primeiro." : "Duas ou mais pendências primeiro."}
          </p>
        </div>
        <Badge variant="secondary" className="shrink-0 tabular-nums">{vm.totalItens} {vm.aba === "inadimplencia" ? (vm.totalItens === 1 ? "cliente" : "clientes") : (vm.totalItens === 1 ? "parcela" : "parcelas")}</Badge>
      </div>

      {vm.aba === "inadimplencia" ? (
        <div className="space-y-3 p-3 sm:p-4">
          {vm.clientesInadimplencia.map((cliente) => <ClienteInadimplente key={cliente.id_lead} cliente={cliente} vm={vm} />)}
        </div>
      ) : (
        <><TabelaParcelas vm={vm} /><CartoesParcelas vm={vm} /></>
      )}
      <Paginacao vm={vm} />
    </section>
  );
}
