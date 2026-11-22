import { readAiEnv, type AiEnv } from "./env";
import { mapHttpError, type AiErrorCode } from "./errors";
import { selectTransport, type Transport } from "./transport";

export type ModelRequest = {
  model: string;
  system: string;
  user: string;
  maxTokens: number;
  temperature: number;
  jsonSchema?: { name: string; schema: object };
};

export type ModelUsage = { tokensIn: number; tokensOut: number; costUsd: number | null };

export type ModelResult =
  | { ok: true; text: string; usage: ModelUsage; latencyMs: number }
  | { ok: false; error: AiErrorCode; usage: ModelUsage | null; latencyMs: number };

type Options = { transport?: Transport; env?: AiEnv; timeoutMs?: number };

let testTransport: Transport | undefined;
// Test seam: lets a unit test inject a transport without threading it through callers.
export function setTransportForTests(t: Transport | undefined) {
  testTransport = t;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

function usageOf(json: unknown): ModelUsage | null {
  const u = (json as { usage?: Record<string, unknown> } | null)?.usage;
  if (!u || typeof u !== "object") return null;
  return { tokensIn: num(u.prompt_tokens) ?? 0, tokensOut: num(u.completion_tokens) ?? 0, costUsd: num(u.cost) };
}

// The only function that talks to a model. Never throws; never includes the key or the request in
// its result.
export async function callModel(req: ModelRequest, o: Options = {}): Promise<ModelResult> {
  const started = Date.now();
  const fail = (error: AiErrorCode, usage: ModelUsage | null = null): ModelResult => ({
    ok: false,
    error,
    usage,
    latencyMs: Date.now() - started,
  });
  const env = o.env ?? readAiEnv(process.env);
  if (!env.apiKey && !env.fake) return fail("not_configured");
  const transport = o.transport ?? testTransport ?? selectTransport(env);

  const body = {
    model: req.model,
    messages: [
      { role: "system", content: req.system },
      { role: "user", content: req.user },
    ],
    max_tokens: req.maxTokens,
    temperature: req.temperature,
    provider: { data_collection: "deny" },
    usage: { include: true },
    ...(req.jsonSchema
      ? {
          response_format: {
            type: "json_schema",
            json_schema: { name: req.jsonSchema.name, strict: true, schema: req.jsonSchema.schema },
          },
        }
      : {}),
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), o.timeoutMs ?? 55_000);
  let res: { status: number; json: unknown };
  try {
    res = await transport(body, { apiKey: env.apiKey ?? "fake", signal: controller.signal });
  } catch (e) {
    return fail(controller.signal.aborted || (e as { name?: string })?.name === "AbortError" ? "timeout" : "network");
  } finally {
    clearTimeout(timer);
  }

  if (res.status < 200 || res.status >= 300) return fail(mapHttpError(res.status));
  const j = res.json as {
    error?: { code?: unknown };
    choices?: { message?: { content?: unknown }; finish_reason?: unknown }[];
  } | null;
  if (j?.error) {
    const code = num(j.error.code);
    return fail(code ? mapHttpError(code) : "upstream");
  }
  const usage = usageOf(res.json);
  const choice = j?.choices?.[0];
  if (choice?.finish_reason === "length") return fail("truncated", usage);
  const content = choice?.message?.content;
  if (typeof content !== "string" || content.trim() === "") return fail("invalid_output", usage);
  return {
    ok: true,
    text: content,
    usage: usage ?? { tokensIn: 0, tokensOut: 0, costUsd: null },
    latencyMs: Date.now() - started,
  };
}
