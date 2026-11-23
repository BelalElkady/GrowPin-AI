import { describe, expect, it } from "vitest";
import { readAiEnv } from "@/lib/ai/env";
import { mapHttpError } from "@/lib/ai/errors";
import { callModel, type ModelRequest } from "@/lib/ai/openrouter";
import type { Transport } from "@/lib/ai/transport";

const KEY = "sk-or-secret-123";
const env = { apiKey: KEY, fake: false };
const req: ModelRequest = {
  model: "a/b",
  system: "sys",
  user: "hi",
  maxTokens: 500,
  temperature: 0.4,
  jsonSchema: { name: "growpin_digest", schema: { type: "object" } },
};

function ok(content: string, extra: Record<string, unknown> = {}, finish = "stop") {
  return {
    status: 200,
    json: {
      choices: [{ message: { content }, finish_reason: finish }],
      usage: { prompt_tokens: 10, completion_tokens: 5, cost: 0.0012, ...extra },
    },
  };
}

function recorder(res: { status: number; json: unknown }) {
  const calls: unknown[] = [];
  const t: Transport = async (body) => {
    calls.push(body);
    return res;
  };
  return { t, calls };
}

describe("callModel", () => {
  it("returns not_configured without calling the transport when no key is set", async () => {
    const r = recorder(ok("x"));
    const out = await callModel(req, { transport: r.t, env: { apiKey: null, fake: false } });
    expect(out).toMatchObject({ ok: false, error: "not_configured" });
    expect(r.calls).toHaveLength(0);
  });

  it("sends provider data_collection deny, usage include, max_tokens and the json_schema response_format", async () => {
    const r = recorder(ok("{}"));
    await callModel(req, { transport: r.t, env });
    expect(r.calls[0]).toMatchObject({
      model: "a/b",
      max_tokens: 500,
      temperature: 0.4,
      provider: { data_collection: "deny" },
      usage: { include: true },
      response_format: { type: "json_schema", json_schema: { name: "growpin_digest", strict: true } },
      messages: [
        { role: "system", content: "sys" },
        { role: "user", content: "hi" },
      ],
    });
  });

  it.each([
    [401, "not_configured"],
    [402, "credits"],
    [403, "refused"],
    [408, "timeout"],
    [429, "rate_limited"],
    [400, "bad_request"],
    [502, "upstream"],
  ])("maps HTTP %i to %s", async (status, code) => {
    const r = recorder({ status, json: {} });
    expect(await callModel(req, { transport: r.t, env })).toMatchObject({ ok: false, error: code });
    expect(mapHttpError(status)).toBe(code);
  });

  it("maps an error object inside a 200 body", async () => {
    const r = recorder({ status: 200, json: { error: { code: 429, message: "slow down" } } });
    expect(await callModel(req, { transport: r.t, env })).toMatchObject({ ok: false, error: "rate_limited" });
    const r2 = recorder({ status: 200, json: { error: { message: "weird" } } });
    expect(await callModel(req, { transport: r2.t, env })).toMatchObject({ ok: false, error: "upstream" });
  });

  it("returns truncated when finish_reason is length and keeps usage", async () => {
    const r = recorder(ok("{\"a\":", {}, "length"));
    const out = await callModel(req, { transport: r.t, env });
    expect(out).toMatchObject({ ok: false, error: "truncated", usage: { tokensIn: 10, tokensOut: 5 } });
  });

  it("returns invalid_output for empty content", async () => {
    const r = recorder(ok("  "));
    expect(await callModel(req, { transport: r.t, env })).toMatchObject({ ok: false, error: "invalid_output" });
  });

  it("returns text, tokens and cost on success", async () => {
    const r = recorder(ok("hi"));
    const out = await callModel(req, { transport: r.t, env });
    expect(out).toMatchObject({ ok: true, text: "hi", usage: { tokensIn: 10, tokensOut: 5, costUsd: 0.0012 } });
  });

  it("reports a null cost when the provider sends none", async () => {
    const r = recorder({ status: 200, json: { choices: [{ message: { content: "x" }, finish_reason: "stop" }], usage: { prompt_tokens: 1, completion_tokens: 1 } } });
    const out = await callModel(req, { transport: r.t, env });
    expect(out).toMatchObject({ ok: true, usage: { costUsd: null } });
  });

  it("returns timeout when the transport never answers", async () => {
    const t: Transport = (_b, o) =>
      new Promise((_res, rej) => o.signal.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))));
    expect(await callModel(req, { transport: t, env, timeoutMs: 20 })).toMatchObject({ ok: false, error: "timeout" });
  });

  it("returns network when the transport throws", async () => {
    const t: Transport = async () => {
      throw new TypeError("fetch failed");
    };
    expect(await callModel(req, { transport: t, env })).toMatchObject({ ok: false, error: "network" });
  });

  it("never puts the api key in the result", async () => {
    const good = await callModel(req, { transport: recorder(ok("fine")).t, env });
    const bad = await callModel(req, { transport: recorder({ status: 401, json: { error: { message: KEY } } }).t, env });
    expect(JSON.stringify(good)).not.toContain(KEY);
    expect(JSON.stringify(bad)).not.toContain(KEY);
  });
});

describe("readAiEnv", () => {
  it("reads the key and treats blank as null", () => {
    expect(readAiEnv({ OPENROUTER_API_KEY: " k " })).toEqual({ apiKey: "k", fake: false });
    expect(readAiEnv({ OPENROUTER_API_KEY: "  " }).apiKey).toBeNull();
  });
  it("enables the fake transport only with AI_FAKE_TRANSPORT=1", () => {
    expect(readAiEnv({ AI_FAKE_TRANSPORT: "1" }).fake).toBe(true);
    expect(readAiEnv({ AI_FAKE_TRANSPORT: "true" }).fake).toBe(false);
  });
  it("ignores AI_FAKE_TRANSPORT when GROWPIN_PRODUCTION is set", () => {
    expect(readAiEnv({ AI_FAKE_TRANSPORT: "1", GROWPIN_PRODUCTION: "1" }).fake).toBe(false);
  });
  it("ignores AI_FAKE_TRANSPORT when VERCEL is set", () => {
    expect(readAiEnv({ AI_FAKE_TRANSPORT: "1", VERCEL: "1" }).fake).toBe(false);
  });
});
