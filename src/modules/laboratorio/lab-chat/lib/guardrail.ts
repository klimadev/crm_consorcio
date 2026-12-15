import type { Perfil } from "@/lib/tipos";

/**
 * Guardrails do lab chat — a primeira linha de defesa é estrutural:
 * rota só existe com flag ligada, só sessão EMPRESA, só tools de leitura.
 * Em produção exige também a origem do provider na allowlist de outbound.
 */
export function labChatHabilitado(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.LAB_CHAT_ENABLED !== "true") return false;
  if (env.CRM_DISABLE_OUTBOUND === "true") {
    const base = (env.LAB_CHAT_BASE_URL ?? "").replace(/\/+$/, "");
    if (!base) return false;
    try {
      const permitidas = (env.CRM_OUTBOUND_ALLOWED_ORIGINS ?? "")
        .split(",")
        .map((o) => o.trim())
        .filter(Boolean);
      return permitidas.includes(new URL(base).origin);
    } catch {
      return false;
    }
  }
  return true;
}

export function labChatPerfilPermitido(perfil: Perfil): boolean {
  return perfil === "EMPRESA";
}
