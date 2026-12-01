type AmbienteOutbound = Pick<
  NodeJS.ProcessEnv,
  "CRM_OUTBOUND_ALLOWED_ORIGINS"
>;

function urlDaRequisicao(input: RequestInfo | URL): URL {
  if (input instanceof Request) {
    return new URL(input.url);
  }

  return new URL(String(input));
}

export function criarFetchComBloqueioOutbound(
  fetchBase: typeof fetch,
  ambiente: AmbienteOutbound,
): typeof fetch {
  const origensPermitidas = new Set(
    (ambiente.CRM_OUTBOUND_ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((origem) => origem.trim())
      .filter(Boolean),
  );

  return async (input, init) => {
    const url = urlDaRequisicao(input);

    if (!origensPermitidas.has(url.origin)) {
      throw new Error(`Outbound externo desabilitado para ${url.host}.`);
    }

    return fetchBase(input, { ...init, redirect: "manual" });
  };
}

export function instalarBloqueioOutbound(): void {
  if (
    process.env.CRM_DISABLE_OUTBOUND !== "true" ||
    typeof globalThis.fetch !== "function"
  ) {
    return;
  }

  globalThis.fetch = criarFetchComBloqueioOutbound(globalThis.fetch, process.env);
}
