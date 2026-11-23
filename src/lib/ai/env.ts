import { isProductionHost } from "@/lib/env";

// The only place the OpenRouter key is read. Server-only: never import this from a client component.

export type AiEnv = { apiKey: string | null; fake: boolean };

// Pure. `fake` (canned model output, no network) is for tests only and is ignored on a production host.
export function readAiEnv(source: Record<string, string | undefined>): AiEnv {
  const key = source.OPENROUTER_API_KEY?.trim();
  return {
    apiKey: key ? key : null,
    fake: source.AI_FAKE_TRANSPORT === "1" && !isProductionHost(source),
  };
}
