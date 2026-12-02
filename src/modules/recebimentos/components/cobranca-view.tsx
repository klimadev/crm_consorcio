"use client";

import {
  AlertTriangle,
  CalendarCheck2,
  CheckCircle2,
  RefreshCw,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCobranca } from "../hooks/use-cobranca";
import type { AbaCobranca, ParcelaCobranca } from "@/lib/api/recebimentos";
import { CobrancaAbas } from "./cobranca-abas";
import { CobrancaFiltros } from "./cobranca-filtros";
import { TabelaParcelas } from "./tabela-parcelas";
import { CartaoClienteMobile } from "./cartao-cliente-mobile";
import { ClienteInadimplencia } from "./cliente-inadimplencia";
import { CobrancaPaginacao } from "./cobranca-paginacao";

const EMPTY_POR_ABA: Record<
  AbaCobranca,
  { titulo: string; descricao: string; icone: LucideIcon }
> = {
  a_vencer: {
    titulo: "Nenhuma parcela a vencer",
    descricao: "Quando uma parcela entrar no período, ela aparece aqui.",
    icone: CalendarCheck2,
  },
  em_atraso: {
    titulo: "Nenhuma parcela em atraso",
    descricao: "A fila está em dia. Novos vencimentos aparecem aqui automaticamente.",
    icone: CheckCircle2,
  },
  inadimplencia: {
    titulo: "Nenhum cliente inadimplente",
    descricao: "Clientes com parcelas pendentes no mês atual ou anterior aparecem aqui.",
    icone: Users,
  },
};

export function CobrancaView() {
  const vm = useCobranca();
  const itensPorAba: ParcelaCobranca[] =
    vm.aba === "inadimplencia" ? [] : vm.itensAberto;
  const clientesInadimplencia =
    vm.aba === "inadimplencia" ? vm.clientesInadimplencia : [];
  const temFiltros = Boolean(
    vm.mesReferencia ||
      vm.aging ||
      vm.busca ||
      vm.idPdv ||
      vm.idFuncionario ||
      vm.dataInicial ||
      vm.dataFinal,
  );
  const areaVazia =
    !vm.carregando &&
    !vm.erro &&
    vm.temDados &&
    itensPorAba.length === 0 &&
    clientesInadimplencia.length === 0;

  return (
    <section className="space-y-4" aria-label="Fila de recebimentos">
      <div className="overflow-hidden rounded-2xl border border-border bg-background-surface">
        <CobrancaAbas
          aba={vm.aba}
          setAba={vm.setAba}
          contadores={vm.contadores}
        />

        <CobrancaFiltros
          mesReferencia={vm.mesReferencia}
          setMesReferencia={vm.setMesReferencia}
          aging={vm.aging}
          setAging={vm.setAging}
          busca={vm.busca}
          setBusca={vm.setBusca}
          idPdv={vm.idPdv}
          setIdPdv={vm.setIdPdv}
          idFuncionario={vm.idFuncionario}
          setIdFuncionario={vm.setIdFuncionario}
          dataInicial={vm.dataInicial}
          setDataInicial={vm.setDataInicial}
          dataFinal={vm.dataFinal}
          setDataFinal={vm.setDataFinal}
          opcoesPdvs={vm.opcoesPdvs}
          opcoesResponsaveis={vm.opcoesResponsaveis}
          ativo={vm.aba}
          onLimparFiltros={vm.limparFiltros}
        />
      </div>

      {vm.erro ? (
        <section className="rounded-xl border border-destructive/25 bg-destructive/5 p-4" role="alert">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" aria-hidden="true" />
            <div>
              <h2 className="text-balance text-sm font-semibold text-foreground">
                Não foi possível atualizar os recebimentos
              </h2>
              <p className="mt-1 text-pretty text-sm text-foreground-muted">
                A fila não foi carregada. Tente novamente; seus filtros continuam salvos.
              </p>
              <p className="mt-1 text-xs text-foreground-disabled">{vm.erro}</p>
              <Button
                size="sm"
                variant="outline"
                className="mt-3 min-h-11 transition-[color,background-color,border-color,box-shadow,scale] duration-150 active:scale-[0.96]"
                onClick={() => void vm.recarregar()}
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Tentar novamente
              </Button>
            </div>
          </div>
        </section>
      ) : null}

      {!vm.erro && vm.carregando ? <CobrancaEsqueleto aba={vm.aba} /> : null}

      {!vm.erro && !vm.carregando && areaVazia ? (
        <CobrancaVazio
          aba={vm.aba}
          temFiltros={temFiltros}
          onLimparFiltros={vm.limparFiltros}
        />
      ) : null}

      {!vm.erro && !vm.carregando && !areaVazia ? (
        <>
          {vm.aba === "inadimplencia" ? (
            <div className="space-y-3">
              {clientesInadimplencia.map((cliente) => {
                const jaAberto = vm.expandido === cliente.id_lead;
                return (
                  <ClienteInadimplencia
                    key={cliente.id_lead}
                    cliente={cliente}
                    estaExpandido={jaAberto}
                    alternar={() => {
                      vm.setExpandido(jaAberto ? null : cliente.id_lead);
                    }}
                    copiarTelefone={vm.copiarTelefone}
                    carregarParcelasDoLead={vm.carregarParcelasDoLead}
                    parcelasDoLead={vm.parcelasDoLead}
                  />
                );
              })}
            </div>
          ) : (
            <>
              <div className="hidden xl:block">
                <TabelaParcelas
                  itens={itensPorAba}
                  aba={vm.aba}
                  expandido={vm.expandido}
                  setExpandido={vm.setExpandido}
                  copiarTelefone={vm.copiarTelefone}
                  carregarParcelasDoLead={vm.carregarParcelasDoLead}
                  parcelasDoLead={vm.parcelasDoLead}
                  carregando={false}
                />
              </div>

              <div className="space-y-3 xl:hidden">
                {itensPorAba.map((parcela) => {
                  const jaAberto = vm.expandido === parcela.id_parcela;
                  return (
                    <CartaoClienteMobile
                      key={parcela.id_parcela}
                      parcela={parcela}
                      estaExpandido={jaAberto}
                      alternar={() => {
                        vm.setExpandido(jaAberto ? null : parcela.id_parcela);
                      }}
                      copiarTelefone={vm.copiarTelefone}
                      carregarParcelasDoLead={vm.carregarParcelasDoLead}
                      parcelasDoLead={vm.parcelasDoLead}
                    />
                  );
                })}
              </div>
            </>
          )}

          <CobrancaPaginacao
            pagina={vm.pagina}
            totalPaginas={vm.totalPaginas}
            totalItens={vm.totalItens}
            porPagina={vm.porPagina}
            setPagina={vm.setPagina}
            disabled={vm.carregando}
          />
        </>
      ) : null}
    </section>
  );
}

function CobrancaVazio({
  aba,
  temFiltros,
  onLimparFiltros,
}: {
  aba: AbaCobranca;
  temFiltros: boolean;
  onLimparFiltros: () => void;
}) {
  const { titulo, descricao, icone: Icone } = EMPTY_POR_ABA[aba];

  return (
    <section className="flex flex-col items-center rounded-2xl border border-dashed border-border bg-background-surface px-6 py-10 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-background-elevated">
        <Icone className="h-5 w-5 text-foreground-muted" aria-hidden="true" />
      </span>
      <h2 className="mt-4 text-balance text-base font-semibold text-foreground">
        {temFiltros ? "Nenhum resultado com estes filtros" : titulo}
      </h2>
      <p className="mt-1 max-w-md text-pretty text-sm text-foreground-muted">
        {temFiltros
          ? "Tente outro período ou limpe os filtros para ver toda a fila."
          : descricao}
      </p>
      {temFiltros ? (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="mt-4 min-h-11 transition-[color,background-color,border-color,box-shadow,scale] duration-150 active:scale-[0.96]"
          onClick={onLimparFiltros}
        >
          Limpar filtros
        </Button>
      ) : null}
    </section>
  );
}

function CobrancaEsqueleto({ aba }: { aba: AbaCobranca }) {
  const linhas = aba === "inadimplencia" ? 3 : 4;

  return (
    <output
      className="block rounded-2xl border border-border bg-background-surface p-4"
      aria-busy="true"
      aria-label="Carregando parcelas"
    >
      <span className="sr-only">Carregando parcelas...</span>
      <div className="h-8 w-2/3 rounded-lg bg-muted animate-shimmer" />
      <div className="mt-4 space-y-2">
        {Array.from({ length: linhas }, (_, indice) => (
          <div key={indice} className="h-14 rounded-lg bg-muted animate-shimmer" />
        ))}
      </div>
    </output>
  );
}
