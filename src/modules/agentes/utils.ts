export function parseArgumentosJson(valor: string): { ok: true; valor: Record<string, unknown> } | { ok: false; erro: string } {
  try {
    const parsed: unknown = JSON.parse(valor || "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, erro: "Os argumentos devem ser um objeto JSON, por exemplo: {\"id\":\"...\"}." };
    }
    return { ok: true, valor: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, erro: "JSON inválido. Revise aspas, vírgulas e chaves." };
  }
}

export function dataParaIso(data: string) {
  return data ? new Date(`${data}T23:59:59.999Z`).toISOString() : null;
}

export function formatarData(data: string | null) {
  if (!data) return "Nunca";
  const parsed = new Date(data);
  return Number.isNaN(parsed.getTime()) ? "Data indisponível" : new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(parsed);
}
