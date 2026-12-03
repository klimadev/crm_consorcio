"use client";

import { Bot, History, KeyRound, LayoutGrid, RefreshCw } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { InlineStatusAlert } from "@/components/shared/inline-status-alert";
import { ModulePageHeader } from "@/components/shared/module-page-header";
import { ModulePageShell } from "@/components/shared/module-page-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CatalogoAgentes } from "./components/catalogo-agentes";
import { ChavesApi } from "./components/chaves-api";
import { EditorAgente } from "./components/editor-agente";
import { HistoricoMcp } from "./components/historico-mcp";
import { TesteAgente } from "./components/teste-agente";
import { useAgentesModule } from "./hooks/use-agentes-module";
import type { ModuloAgentesProps, SecaoAgentes, StatusMcp } from "./types";

const SECOES_TABS: Array<{ id: SecaoAgentes; label: string; icone: typeof LayoutGrid }> = [
  { id: "chaves", label: "Conectar", icone: KeyRound },
  { id: "catalogo", label: "Perfis", icone: LayoutGrid },
  { id: "historico", label: "Atividade", icone: History },
];

const SECAO_DEEPLINK_MAP: Record<string, SecaoAgentes> = {
  conexao: "chaves",
  agentes: "catalogo",
  atividade: "historico",
};

function badgeStatusMcp(status: StatusMcp) {
  if (!status.enabled) return <Badge key="mcp-disabled" variant="secondary">MCP desativado</Badge>;
  const modos = {
    shadow: { label: "Modo simulação", variant: "info" },
    read: { label: "Somente leitura", variant: "success" },
    approved_write: { label: "Escritas sempre com aprovação", variant: "warning" },
    full_write: { label: "Escritas seguem autonomia do agente", variant: "warning" },
  } as const;
  const modo = modos[status.mode];
  return <Badge key={`mcp-${status.mode}`} variant={modo.variant}>{modo.label}</Badge>;
}

export function ModuloAgentes({ perfil, statusMcp }: ModuloAgentesProps) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const vm = useAgentesModule({ perfil, statusMcp });
  const { setSecao } = vm;
  const secaoParam = searchParams.get("secao") ?? "conexao";
  const secaoAtiva: SecaoAgentes = vm.secao === "chaves" || vm.secao === "historico" ? vm.secao : "catalogo";

  useEffect(() => {
    setSecao(SECAO_DEEPLINK_MAP[secaoParam] ?? "chaves");
  }, [secaoParam, setSecao]);

  function abrirSecao(secao: SecaoAgentes) {
    vm.setSecao(secao);
    const params = new URLSearchParams(searchParams.toString());
    const deepLink = Object.entries(SECAO_DEEPLINK_MAP).find(([, valor]) => valor === secao)?.[0] ?? "conexao";
    params.set("secao", deepLink);
    router.replace(`/agentes?${params.toString()}`, { scroll: false });
  }

  return (
    <ModulePageShell spacing="md">
      <ModulePageHeader
        title="Agentes e integrações"
        subtitle="Conecte Claude Code, Cursor ou outro cliente MCP para consultar e agir no CRM usando as suas permissões."
        icon={<Bot className="h-6 w-6" />}
        iconTone="blue"
        badges={[badgeStatusMcp(statusMcp), <Badge key="external" variant="secondary">Sem LLM ou WhatsApp no CRM</Badge>]}
        actions={<Button variant="outline" onClick={() => abrirSecao("chaves")}><KeyRound className="mr-2 h-4 w-4" />Abrir guia</Button>}
      />
      {vm.erro ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <InlineStatusAlert variant="error" message={vm.erro} className="flex-1" />
          <Button size="sm" variant="outline" onClick={() => void vm.carregar()}><RefreshCw className="mr-2 h-4 w-4" />Tentar novamente</Button>
        </div>
      ) : null}
      <Tabs value={secaoAtiva} onValueChange={(valor) => abrirSecao(valor as SecaoAgentes)} className="w-full">
        <div className="overflow-x-auto pb-1">
          <TabsList className="grid w-full min-w-0 grid-cols-3 rounded-xl p-1" aria-label="Seções de agentes">
            {SECOES_TABS.map(({ id, label, icone: Icone }) => (
              <TabsTrigger key={id} value={id} className="gap-1.5 rounded-lg text-xs sm:text-sm">
                <Icone className="h-4 w-4" aria-hidden="true" />
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <TabsContent value="chaves" className="mt-4">
          <ChavesApi vm={vm} />
        </TabsContent>

        <TabsContent value="catalogo" className="mt-4">
          {vm.secao === "editor" ? <EditorAgente vm={vm} /> : null}
          {vm.secao === "teste" ? <TesteAgente vm={vm} /> : null}
          {vm.secao === "catalogo" ? (
            <div className="space-y-4">
              <div>
                <h2 className="font-semibold">Perfis de agente</h2>
                <p className="text-sm text-foreground-muted">Instale presets prontos ou edite seus próprios perfis.</p>
              </div>
              <CatalogoAgentes vm={vm} />
            </div>
          ) : null}
        </TabsContent>

        <TabsContent value="historico" className="mt-4">
          <div className="space-y-4">
            <div>
              <h2 className="font-semibold">Atividade e auditoria</h2>
              <p className="text-sm text-foreground-muted">Execuções de tools, decisões e correlation IDs.</p>
            </div>
            <HistoricoMcp vm={vm} />
          </div>
        </TabsContent>
      </Tabs>
    </ModulePageShell>
  );
}
