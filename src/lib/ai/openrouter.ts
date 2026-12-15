import { readAiEnv, type AiEnv } from "./env";
import { mapHttpError, type AiErrorCode } from "./errors";
import { sanitize } from "./schemas";
import { selectTransport, type Transport } from "./transport";

export type ToolCall = { id: string; name: string; arguments: string };

export type ChatMessage =
  | { role: "assistant"; content: string | null; toolCalls: ToolCall[] }
  | { role: "tool"; toolCallId: string; content: string }
  | { role: "user"; content: string };

export type ToolDef = { name: string; description: string; parameters: object };

export type ModelRequest = {
  model: string;
  system: string;
  user: string;
  maxTokens: number;
  temperature: number;
  jsonSchema?: { name: string; schema: object };
  // Tool calling: `messages` follow the system and user messages; `tools` replace `jsonSchema`.
  messages?: ChatMessage[];
  tools?: ToolDef[];
  toolChoice?: "auto" | { name: string };
};

export type ModelUsage = { tokensIn: number; tokensOut: number; costUsd: number | null };

export type ModelResult =
  | { ok: true; text: string; toolCalls: ToolCall[]; usage: ModelUsage; latencyMs: number }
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

const wireMessage = (m: ChatMessage) =>
  m.role === "assistant"
    ? {
        role: "assistant",
        content: m.content,
        tool_calls: m.toolCalls.map((c) => ({
          id: c.id,
          type: "function",
          function: { name: c.name, arguments: c.arguments },
        })),
      }
    : m.role === "tool"
      ? { role: "tool", tool_call_id: m.toolCallId, content: m.content }
      : { role: "user", content: m.content };

// A provider's tool calls, or null when one is missing its id, name or string arguments.
function parseToolCalls(raw: unknown): ToolCall[] | null {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) return null;
  const out: ToolCall[] = [];
  for (const c of raw) {
    const fn = (c as { function?: { name?: unknown; arguments?: unknown } } | null)?.function;
    const id = (c as { id?: unknown } | null)?.id;
    if (typeof id !== "string" || id === "") return null;
    if (typeof fn?.name !== "string" || fn.name === "" || typeof fn.arguments !== "string") return null;
    out.push({ id, name: fn.name, arguments: fn.arguments });
  }
  return out;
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
      ...(req.messages?.map(wireMessage) ?? []),
    ],
    max_tokens: req.maxTokens,
    temperature: req.temperature,
    provider: { data_collection: "deny" },
    usage: { include: true },
    ...(req.tools
      ? {
          tools: req.tools.map((t) => ({
            type: "function",
            function: { name: t.name, description: t.description, parameters: sanitize(t.parameters) },
          })),
          ...(req.toolChoice
            ? {
                tool_choice:
                  req.toolChoice === "auto"
                    ? "auto"
                    : { type: "function", function: { name: req.toolChoice.name } },
              }
            : {}),
        }
      : {}),
    ...(req.jsonSchema && !req.tools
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
    choices?: { message?: { content?: unknown; tool_calls?: unknown }; finish_reason?: unknown }[];
  } | null;
  if (j?.error) {
    const code = num(j.error.code);
    return fail(code ? mapHttpError(code) : "upstream");
  }
  const usage = usageOf(res.json);
  const choice = j?.choices?.[0];
  if (choice?.finish_reason === "length") return fail("truncated", usage);
  const toolCalls = parseToolCalls(choice?.message?.tool_calls);
  if (!toolCalls) return fail("invalid_output", usage);
  const content = choice?.message?.content;
  if (toolCalls.length > 0)
    return {
      ok: true,
      text: typeof content === "string" ? content : "",
      toolCalls,
      usage: usage ?? { tokensIn: 0, tokensOut: 0, costUsd: null },
      latencyMs: Date.now() - started,
    };
  if (typeof content !== "string" || content.trim() === "") return fail("invalid_output", usage);
  return {
    ok: true,
    text: content,
    toolCalls: [],
    usage: usage ?? { tokensIn: 0, tokensOut: 0, costUsd: null },
    latencyMs: Date.now() - started,
  };
}
