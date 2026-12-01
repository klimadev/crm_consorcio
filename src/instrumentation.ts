import { instalarBloqueioOutbound } from "./lib/outbound-guard";

export function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    instalarBloqueioOutbound();
  }
}
