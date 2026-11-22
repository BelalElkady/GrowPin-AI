import type { AiEnv } from "./env";

export type Transport = (
  body: unknown,
  o: { apiKey: string; signal: AbortSignal },
) => Promise<{ status: number; json: unknown }>;

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";

export const httpTransport: Transport = async (body, { apiKey, signal }) => {
  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "X-Title": "GrowPin AI",
    },
    body: JSON.stringify(body),
    signal,
  });
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
};

// Canned output per schema name, installed by ./canned (kept out of this file to avoid a cycle).
let canned: (name: string) => unknown = () => ({});
export function setCannedOutput(fn: (name: string) => unknown) {
  canned = fn;
}

export const fakeTransport: Transport = async (body) => {
  const name =
    (body as { response_format?: { json_schema?: { name?: string } } }).response_format?.json_schema
      ?.name ?? "";
  return {
    status: 200,
    json: {
      choices: [{ message: { content: JSON.stringify(canned(name)) }, finish_reason: "stop" }],
      usage: { prompt_tokens: 100, completion_tokens: 50, cost: 0.0001 },
    },
  };
};

export function selectTransport(env: AiEnv): Transport {
  return env.fake ? fakeTransport : httpTransport;
}
