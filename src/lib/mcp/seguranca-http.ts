const LIMITE_BODY_PADRAO = 15 * 1024 * 1024;
const METODOS_PERMITIDOS = new Set(["GET", "POST", "DELETE"]);

export type ResultadoSegurancaMcp =
  | { ok: true; bearer: string }
  | {
      ok: false;
      status: 400 | 401 | 403 | 405 | 413;
      erro: string;
      headers?: Record<string, string>;
    };

function listaConfigurada(valor?: string): Set<string> {
  return new Set(
    (valor ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  );
}

export function validarRequisicaoMcp({
  method,
  url,
  headers,
  ambiente,
}: {
  method: string;
  url: string;
  headers: Record<string, string | undefined>;
  ambiente: NodeJS.ProcessEnv;
}): ResultadoSegurancaMcp {
  if (!METODOS_PERMITIDOS.has(method)) {
    return {
      ok: false,
      status: 405,
      erro: "Método não permitido.",
      headers: { Allow: "GET, POST, DELETE" },
    };
  }

  const autorizacao = headers.authorization;
  const bearer = autorizacao?.match(/^Bearer\s+(\S+)$/)?.[1];
  if (!bearer) {
    return {
      ok: false,
      status: 401,
      erro: "Não autenticado.",
      headers: { "WWW-Authenticate": "Bearer" },
    };
  }

  const limiteBody = Number(
    ambiente.MCP_MAX_BODY_BYTES ?? LIMITE_BODY_PADRAO,
  );
  const contentLength = Number(headers["content-length"] ?? 0);
  if (
    Number.isFinite(limiteBody) &&
    limiteBody > 0 &&
    Number.isFinite(contentLength) &&
    contentLength > limiteBody
  ) {
    return { ok: false, status: 413, erro: "Corpo da requisição muito grande." };
  }

  const urlRequisicao = new URL(url);
  const host = headers.host ?? urlRequisicao.host;
  const https = headers["x-forwarded-proto"] === "https" || urlRequisicao.protocol === "https:";
  const hostsLoopback = new Set(["localhost", "127.0.0.1", "[::1]"]);
  const hostSemPorta = host.replace(/:\d+$/, "");
  const loopback = hostsLoopback.has(urlRequisicao.hostname) || hostsLoopback.has(hostSemPorta);
  const stagingLoopback = ambiente.CRM_ENV === "staging" && loopback;
  if (ambiente.NODE_ENV === "production" && !https && !stagingLoopback) {
    return { ok: false, status: 400, erro: "HTTPS obrigatório." };
  }

  const hostsPermitidos = listaConfigurada(ambiente.MCP_ALLOWED_HOSTS);
  if (ambiente.NODE_ENV === "production" && hostsPermitidos.size === 0) {
    return { ok: false, status: 403, erro: "MCP_ALLOWED_HOSTS não configurado." };
  }
  if (hostsPermitidos.size > 0 && !hostsPermitidos.has(host)) {
    return { ok: false, status: 403, erro: "Host não permitido." };
  }

  const origin = headers.origin;
  const origensPermitidas = listaConfigurada(ambiente.MCP_ALLOWED_ORIGINS);
  if (origin && (!origensPermitidas.has(origin))) {
    return { ok: false, status: 403, erro: "Origin não permitida." };
  }

  return { ok: true, bearer };
}
