import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
let user: { id: string } | null = { id: "u1" };
let isAdmin = true;
const versionBodies: Record<number, string> = { 1: "ACTIVE BODY", 2: "DRAFT BODY" };

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: { getUser: async () => ({ data: { user } }) },
    rpc,
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const q = {
        select: () => q,
        eq: (c: string, v: unknown) => {
          filters[c] = v;
          return q;
        },
        maybeSingle: async () => {
          if (table === "agents")
            return {
              data: filters.key === "strategy"
                ? { key: "strategy", kind: "specialist", model: "a/b", max_tokens: 1000, temperature: "0.5" }
                : filters.key === "article_writer"
                  ? { key: "article_writer", kind: "calendar", model: "a/b", max_tokens: 8000, temperature: "0.6" }
                  : null,
            };
          const body = versionBodies[filters.version as number];
          return { data: body ? { body } : null };
        },
      };
      return q;
    },
  }),
}));

import { setTransportForTests } from "@/lib/ai/openrouter";
import type { Transport } from "@/lib/ai/transport";
import { cannedOutput } from "@/lib/ai/schemas";
import { testAgentAction } from "@/lib/admin/actions";

let bodies: string[] = [];
function transport(status: number, content?: string): Transport {
  return async (body) => {
    bodies.push(JSON.stringify(body));
    return {
      status,
      json:
        status === 200
          ? {
              choices: [{ message: { content } , finish_reason: "stop" }],
              usage: { prompt_tokens: 120, completion_tokens: 40, cost: 0.0042 },
            }
          : {},
    };
  };
}

beforeEach(() => {
  process.env.OPENROUTER_API_KEY = "test-key";
  rpc.mockReset();
  rpc.mockImplementation(async (name: string) =>
    name === "is_platform_admin" ? { data: isAdmin, error: null } : { data: "call-1", error: null },
  );
  user = { id: "u1" };
  isAdmin = true;
  bodies = [];
});
afterEach(() => {
  setTransportForTests(undefined);
  delete process.env.OPENROUTER_API_KEY;
});

describe("testAgentAction", () => {
  it("returns not_allowed for a non-admin and makes no model call", async () => {
    isAdmin = false;
    setTransportForTests(transport(200, "{}"));
    expect(await testAgentAction("en", "strategy", 1, "en")).toEqual({ ok: false, error: "not_allowed" });
    expect(bodies).toHaveLength(0);
    expect(rpc).not.toHaveBeenCalledWith("admin_record_test_call", expect.anything());
  });

  it("records a successful call with tokens and cost and returns parsed output", async () => {
    setTransportForTests(transport(200, JSON.stringify(cannedOutput("specialist"))));
    const r = await testAgentAction("en", "strategy", 1, "en");
    expect(r).toMatchObject({ ok: true, data: { outcome: "ok", usage: { tokensIn: 120, tokensOut: 40, costUsd: 0.0042 } } });
    expect(rpc).toHaveBeenCalledWith(
      "admin_record_test_call",
      expect.objectContaining({ _agent: "strategy", _version: 1, _tokens_in: 120, _tokens_out: 40, _cost: 0.0042, _outcome: "ok" }),
    );
  });

  it("returns invalid_output with issues and raw text when the JSON fails the schema, and still records the call", async () => {
    setTransportForTests(transport(200, '{"narrative": ""}'));
    const r = await testAgentAction("en", "strategy", 1, "en");
    expect(r).toMatchObject({ ok: true, data: { outcome: "invalid_output", text: '{"narrative": ""}' } });
    expect(r.ok && r.data.issues.length).toBeGreaterThan(0);
    expect(rpc).toHaveBeenCalledWith("admin_record_test_call", expect.objectContaining({ _outcome: "invalid_output" }));
  });

  it("returns credits on HTTP 402 and records outcome credits", async () => {
    setTransportForTests(transport(402));
    const r = await testAgentAction("en", "strategy", 1, "en");
    expect(r).toMatchObject({ ok: true, data: { outcome: "credits" } });
    expect(rpc).toHaveBeenCalledWith("admin_record_test_call", expect.objectContaining({ _outcome: "credits" }));
  });

  it("uses the chosen non-active version's body and appends the contract", async () => {
    setTransportForTests(transport(200, JSON.stringify(cannedOutput("specialist"))));
    await testAgentAction("en", "strategy", 2, "ar");
    expect(bodies[0]).toContain("DRAFT BODY");
    expect(bodies[0]).not.toContain("ACTIVE BODY");
    expect(bodies[0]).toContain("Output contract");
    expect(bodies[0]).toContain("Modern Standard Arabic");
  });

  it("tests the article writer with an article's contract and a blog to write", async () => {
    const written = { ref: 1, idea: "i", category: "engagement", pillar: "p", format: "guide", cta: "c", title_en: "t", meta_description_en: "m", slug_en: "s", focus_keyword_en: "k", body_en: "b" };
    setTransportForTests(transport(200, JSON.stringify({ posts: [written] })));
    const r = await testAgentAction("en", "article_writer", 1, "en");
    expect(r).toMatchObject({ ok: true, data: { outcome: "ok", parsed: { posts: [{ body_en: "b" }] } } });
    expect(bodies[0]).toContain("CHANNEL GUIDE");
    expect(bodies[0]).toContain("body_en");
    expect(bodies[0]).not.toContain("caption_linkedin_en");
  });

  it("rejects an unknown version or agent", async () => {
    setTransportForTests(transport(200, "{}"));
    expect(await testAgentAction("en", "strategy", 9, "en")).toEqual({ ok: false, error: "not_found" });
    expect(await testAgentAction("en", "nope", 1, "en")).toEqual({ ok: false, error: "not_found" });
    expect(await testAgentAction("en", "strategy", 1, "fr" as "en")).toEqual({ ok: false, error: "invalid_input" });
  });
});
