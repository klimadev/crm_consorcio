import { describe, expect, it } from "vitest";
import {
  labChatHabilitado,
  labChatPerfilPermitido,
} from "@/modules/laboratorio/lab-chat/lib/guardrail";

describe("guardrail do lab chat", () => {
  it("exige flag ligada; com outbound desabilitado exige origem na allowlist", () => {
    const env = (e: Record<string, string>) => e as NodeJS.ProcessEnv;
    expect(labChatHabilitado(env({ LAB_CHAT_ENABLED: "true" }))).toBe(true);
    expect(labChatHabilitado(env({ LAB_CHAT_ENABLED: "false" }))).toBe(false);
    expect(labChatHabilitado(env({}))).toBe(false);
    expect(
      labChatHabilitado(
        env({
          CRM_DISABLE_OUTBOUND: "true",
          CRM_OUTBOUND_ALLOWED_ORIGINS: "http://177.153.38.26:20128",
          LAB_CHAT_BASE_URL: "http://177.153.38.26:20128/v1",
          LAB_CHAT_ENABLED: "true",
        }),
      ),
    ).toBe(true);
    expect(
      labChatHabilitado(
        env({ CRM_DISABLE_OUTBOUND: "true", LAB_CHAT_BASE_URL: "http://h/v1", LAB_CHAT_ENABLED: "true" }),
      ),
    ).toBe(false);
  });

  it("só EMPRESA acessa", () => {
    expect(labChatPerfilPermitido("EMPRESA")).toBe(true);
    expect(labChatPerfilPermitido("GERENTE")).toBe(false);
    expect(labChatPerfilPermitido("COLABORADOR")).toBe(false);
  });
});
