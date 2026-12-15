"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, Check, FlaskConical, Loader2, PenLine, Square, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Balao = {
  papel: "user" | "assistant";
  texto: string;
  tools?: string[];
  /** Etapa ativa da resposta em andamento: pensando, executando tool ou escrevendo. */
  etapa?: "pensando" | "executando" | "escrevendo";
  ferramentaAtual?: string | null;
  ultimaFerramenta?: string | null;
};

const SUGESTOES = [
  "Quantos leads estão parados há mais de 7 dias?",
  "Resuma o funil: quantos leads por estágio?",
  "Quais parcelas estão em atraso?",
  "Quem são os funcionários ativos por PDV?",
];

/** Markdown leve e seguro: headings, listas (item/numerada), tabelas, negrito/itálico e código inline — sem HTML cru. */
function renderInline(texto: string, chave: string) {
  const partes = texto.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g).filter(Boolean);
  return partes.map((parte, i) => {
    if (parte.startsWith("**") && parte.endsWith("**")) {
      return <strong key={`${chave}-${i}`}>{parte.slice(2, -2)}</strong>;
    }
    if (parte.startsWith("*") && parte.endsWith("*") && !parte.startsWith("**")) {
      return <em key={`${chave}-${i}`}>{parte.slice(1, -1)}</em>;
    }
    if (parte.startsWith("`") && parte.endsWith("`")) {
      return (
        <code key={`${chave}-${i}`} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">
          {parte.slice(1, -1)}
        </code>
      );
    }
    return <span key={`${chave}-${i}`}>{parte}</span>;
  });
}

function celulasTabela(linha: string): string[] | null {
  const aparada = linha.trim();
  if (!aparada.startsWith("|") || !aparada.endsWith("|")) return null;
  return aparada.slice(1, -1).split("|").map((celula) => celula.trim());
}

function ehSeparadorTabela(linha: string): boolean {
  const celulas = celulasTabela(linha);
  return !!celulas && celulas.every((celula) => /^:?-{2,}:?$/.test(celula));
}

function renderMarkdown(texto: string) {
  const linhas = texto.split("\n");
  const blocos: React.ReactNode[] = [];
  let lista: string[] = [];
  let listaNumerada = false;
  const flushLista = (chave: string) => {
    if (lista.length === 0) return;
    const itens = lista;
    const numerada = listaNumerada;
    lista = [];
    listaNumerada = false;
    const classe = numerada ? "my-2 list-decimal space-y-1 pl-5" : "my-2 list-disc space-y-1 pl-5";
    const conteudo = itens.map((item, i) => (
      <li key={i}>{renderInline(item, `${chave}-${i}`)}</li>
    ));
    blocos.push(
      numerada ? (
        <ol key={chave} className={classe}>{conteudo}</ol>
      ) : (
        <ul key={chave} className={classe}>{conteudo}</ul>
      ),
    );
  };
  for (let i = 0; i < linhas.length; i += 1) {
    const linha = linhas[i];
    // Linha de cabeçalho seguida de separador (---|---) inicia uma tabela.
    if (celulasTabela(linha) && ehSeparadorTabela(linhas[i + 1] ?? "")) {
      flushLista(`lista-tabela-${i}`);
      const cabecalho = celulasTabela(linha) ?? [];
      const corpo: string[][] = [];
      let j = i + 2;
      for (; j < linhas.length; j += 1) {
        const celulas = celulasTabela(linhas[j]);
        if (!celulas) break;
        corpo.push(celulas);
      }
      blocos.push(
        <div key={`tabela-${i}`} className="my-3 overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-border bg-muted/50">
                {cabecalho.map((celula, c) => (
                  <th key={c} className="px-3 py-2 font-semibold">
                    {renderInline(celula, `tab-${i}-c-${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {corpo.map((row, r) => (
                <tr key={r} className={r % 2 === 1 ? "bg-muted/30" : undefined}>
                  {cabecalho.map((_, c) => (
                    <td key={c} className="px-3 py-2 align-top">
                      {renderInline(row[c] ?? "", `tab-${i}-r${r}-c${c}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      i = j - 1;
      continue;
    }
    const item = linha.match(/^\s*[-*]\s+(.*)$/) ?? linha.match(/^\s*\d+[.)]\s+(.*)$/);
    if (item) {
      if (lista.length > 0 && listaNumerada !== /^\s*\d+[.)]\s+/.test(linha)) flushLista(`lista-troca-${i}`);
      listaNumerada = /^\s*\d+[.)]\s+/.test(linha);
      lista.push(item[1]);
      continue;
    }
    flushLista(`lista-${i}`);
    if (linha.startsWith("### ")) {
      blocos.push(
        <h3 key={i} className="mb-1 mt-3 font-semibold">
          {renderInline(linha.slice(4), `h-${i}`)}
        </h3>,
      );
    } else if (linha.startsWith("## ")) {
      blocos.push(
        <h2 key={i} className="mb-1 mt-3 text-base font-semibold">
          {renderInline(linha.slice(3), `h-${i}`)}
        </h2>,
      );
    } else if (linha.trim() === "") {
      blocos.push(<div key={i} className="h-2" />);
    } else {
      blocos.push(
        <p key={i} className="leading-7">
          {renderInline(linha, `p-${i}`)}
        </p>,
      );
    }
  }
  flushLista("lista-fim");
  return blocos;
}

export function LabChatPage() {
  const [baloes, setBaloes] = useState<Balao[]>([]);
  const [entrada, setEntrada] = useState("");
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const fimRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    fimRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [baloes, carregando]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [entrada]);

  async function enviar(textoBruto?: string) {
    const texto = (textoBruto ?? entrada).trim();
    if (!texto || carregando) return;
    setErro(null);
    setEntrada("");
    const historico: Balao[] = [...baloes, { papel: "user", texto }];
    setBaloes([...historico, { papel: "assistant", texto: "", tools: [], etapa: "pensando", ferramentaAtual: null }]);
    setCarregando(true);
    abortRef.current = new AbortController();

    try {
      const resp = await fetch("/api/lab/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mensagens: historico.map((b) => ({ role: b.papel, content: b.texto })),
        }),
        signal: abortRef.current.signal,
      });
      if (!resp.ok || !resp.body) {
        const corpo = await resp.json().catch(() => null);
        throw new Error(corpo?.erro ?? `Erro ${resp.status}`);
      }
      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const linhas = buffer.split("\n");
        buffer = linhas.pop() ?? "";
        for (const linha of linhas) {
          if (!linha.startsWith("data:")) continue;
          const evento = JSON.parse(linha.slice(5)) as { tipo: string; texto?: string; nome?: string; erro?: string };
          if (evento.tipo === "delta" && evento.texto) {
            const delta = evento.texto;
            setBaloes((atuais) =>
              atuais.map((b, i) =>
                i === atuais.length - 1 ? { ...b, texto: b.texto + delta, etapa: "escrevendo", ferramentaAtual: null } : b,
              ),
            );
          } else if (evento.tipo === "tool_call" && evento.nome) {
            const nome = evento.nome;
            setBaloes((atuais) =>
              atuais.map((b, i) =>
                i === atuais.length - 1
                  ? { ...b, tools: [...(b.tools ?? []), nome], etapa: "executando", ferramentaAtual: nome }
                  : b,
              ),
            );
          } else if (evento.tipo === "tool_result" && evento.nome) {
            const nome = evento.nome;
            setBaloes((atuais) =>
              atuais.map((b, i) =>
                i === atuais.length - 1
                  ? { ...b, etapa: "pensando", ferramentaAtual: null, ultimaFerramenta: nome }
                  : b,
              ),
            );
          } else if (evento.tipo === "erro") {
            throw new Error(evento.erro ?? "Erro no stream");
          }
        }
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setErro(error instanceof Error ? error.message : "Erro inesperado");
    } finally {
      setCarregando(false);
    }
  }

  const vazio = baloes.length === 0;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 pb-4">
      {vazio ? (
        <div className="flex flex-col items-center gap-6 py-14 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
            <FlaskConical className="h-6 w-6 text-foreground-muted" />
          </div>
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">Como posso ajudar no CRM?</h2>
            <p className="mt-2 text-sm text-foreground-muted">
              Agente de laboratório, somente leitura via MCP. Ele consulta leads, financeiro, metas e equipe —
              nada é alterado.
            </p>
          </div>
          <div className="flex max-w-xl flex-wrap justify-center gap-2">
            {SUGESTOES.map((sugestao) => (
              <button
                key={sugestao}
                type="button"
                onClick={() => void enviar(sugestao)}
                className="rounded-full border border-border bg-background px-3.5 py-2 text-sm text-foreground-muted transition hover:bg-muted hover:text-foreground"
              >
                {sugestao}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-8 py-2">
          {baloes.map((b, i) =>
            b.papel === "user" ? (
              <div key={i} className="flex justify-end">
                <div className="max-w-[75%] rounded-3xl bg-muted px-4 py-2.5 text-[15px] leading-6">
                  {b.texto}
                </div>
              </div>
            ) : (
              <div key={i} className="flex gap-3">
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-foreground text-background">
                  <FlaskConical className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1 text-[15px] text-foreground">
                  {carregando && i === baloes.length - 1 && b.etapa && (
                    <div className="mb-3 flex flex-col gap-1.5 text-[13px] text-foreground-muted" aria-live="polite">
                      <span className="inline-flex items-center gap-2">
                        {b.etapa === "pensando" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : b.etapa === "executando" ? (
                          <Wrench className="h-3.5 w-3.5 animate-pulse" />
                        ) : (
                          <PenLine className="h-3.5 w-3.5" />
                        )}
                        {b.etapa === "pensando" && <span>Pensando…</span>}
                        {b.etapa === "executando" && (
                          <span className="inline-flex flex-wrap items-center gap-x-2">
                            Consultando o CRM
                            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs">{b.ferramentaAtual}</code>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          </span>
                        )}
                        {b.etapa === "escrevendo" && <span>Escrevendo…</span>}
                      </span>
                      {b.etapa === "pensando" && b.ultimaFerramenta && (
                        <span className="inline-flex items-center gap-1.5 pl-5 text-xs">
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                          <code className="font-mono">{b.ultimaFerramenta}</code> concluída
                        </span>
                      )}
                      <span className="flex gap-1 pl-5 pt-0.5" aria-hidden="true">
                        {[0, 1, 2].map((ponto) => (
                          <span
                            key={ponto}
                            className="h-1.5 w-1.5 animate-bounce rounded-full bg-foreground-muted/60"
                            style={{ animationDelay: `${ponto * 150}ms` }}
                          />
                        ))}
                      </span>
                    </div>
                  )}
                  {b.texto ? renderMarkdown(b.texto) : null}
                  {b.tools && b.tools.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {b.tools.map((t, j) => (
                        <span
                          key={j}
                          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2.5 py-1 font-mono text-xs text-foreground-muted"
                        >
                          <Wrench className="h-3 w-3" /> {t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ),
          )}
          <div ref={fimRef} />
        </div>
      )}

      {erro && (
        <p className="rounded-2xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {erro}
        </p>
      )}

      <div className="sticky bottom-0 bg-gradient-to-t from-background via-background/95 to-transparent pb-1 pt-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void enviar();
          }}
          className={cn(
            "rounded-3xl border border-border bg-background shadow-sm transition focus-within:border-foreground/40 focus-within:ring-2 focus-within:ring-foreground/10",
          )}
        >
          <textarea
            ref={textareaRef}
            value={entrada}
            onChange={(e) => setEntrada(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void enviar();
              }
            }}
            placeholder="Pergunte sobre leads, financeiro, metas ou equipe…"
            rows={1}
            className="max-h-[200px] w-full resize-none bg-transparent px-4 pb-2 pt-3.5 text-[15px] outline-none focus-visible:outline-none placeholder:text-foreground-muted/70"
          />
          <div className="flex items-center justify-between px-3 pb-2.5">
            <span className="pl-1 text-xs text-foreground-muted">Somente leitura · Enter envia · Shift+Enter quebra linha</span>
            {carregando ? (
              <Button
                type="button"
                size="icon"
                className="h-9 w-9 rounded-full"
                onClick={() => abortRef.current?.abort()}
                aria-label="Parar resposta"
              >
                <Square className="h-4 w-4" />
              </Button>
            ) : (
              <Button
                type="submit"
                size="icon"
                disabled={!entrada.trim()}
                className="h-9 w-9 rounded-full"
                aria-label="Enviar"
              >
                <ArrowUp className="h-4.5 w-4.5" />
              </Button>
            )}
          </div>
        </form>
        <p className="pt-2 text-center text-xs text-foreground-muted">
          O Lab Chat pode errar. Confira números importantes direto nas telas do CRM.
        </p>
      </div>
    </div>
  );
}
