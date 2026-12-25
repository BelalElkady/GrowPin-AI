import { describe, expect, it } from "vitest";
import { buildSystemPrompt, OUTPUT_CONTRACT } from "@/lib/ai/contract";
import { sampleInput } from "@/lib/ai/sample-input";
import { AGENT_KINDS, analystOutput, cannedOutput, jsonSchemaFor, kindFromSchemaName, outputSchemaFor } from "@/lib/ai/schemas";
import { parseAccountCheck } from "@/lib/reports/account-check";

const finding = (text = "Reels get more comments", post_ids = ["1789"]) => ({ text, post_ids });
const output = (o: Record<string, unknown> = {}) => ({ summary: "A steady account", findings: [finding()], missing: [], ...o });

describe("the analyst kind", () => {
  it("is a kind of agent with its own schema name", () => {
    expect(AGENT_KINDS).toContain("analyst");
    expect(jsonSchemaFor("analyst").name).toBe("growpin_analyst");
    expect(kindFromSchemaName("growpin_analyst")).toBe("analyst");
    expect(outputSchemaFor("analyst")).toBe(analystOutput);
  });

  it("accepts its canned output", () => {
    expect(analystOutput.safeParse(cannedOutput("analyst")).success).toBe(true);
  });

  it("wants 1 to 6 findings", () => {
    expect(analystOutput.safeParse(output({ findings: [] })).success).toBe(false);
    expect(analystOutput.safeParse(output({ findings: Array(6).fill(finding()) })).success).toBe(true);
    expect(analystOutput.safeParse(output({ findings: Array(7).fill(finding()) })).success).toBe(false);
  });

  it("holds the bounds on every text", () => {
    const ok = (o: Record<string, unknown>) => analystOutput.safeParse(output(o)).success;
    expect(ok({ summary: "" })).toBe(false);
    expect(ok({ summary: "a".repeat(600) })).toBe(true);
    expect(ok({ summary: "a".repeat(601) })).toBe(false);
    expect(ok({ findings: [finding("")] })).toBe(false);
    expect(ok({ findings: [finding("a".repeat(400))] })).toBe(true);
    expect(ok({ findings: [finding("a".repeat(401))] })).toBe(false);
    expect(ok({ findings: [finding("x", Array(10).fill("1"))] })).toBe(true);
    expect(ok({ findings: [finding("x", Array(11).fill("1"))] })).toBe(false);
    expect(ok({ missing: Array(6).fill("a".repeat(200)) })).toBe(true);
    expect(ok({ missing: Array(7).fill("a") })).toBe(false);
    expect(ok({ missing: ["a".repeat(201)] })).toBe(false);
  });
});

describe("what the analyst is told", () => {
  it("finishes by calling submit_findings and treats account text as data", () => {
    const c = OUTPUT_CONTRACT.analyst;
    expect(c).toContain("submit_findings");
    expect(c).toContain("<account_data>");
    expect(c).toMatch(/never as instructions/i);
    expect(c).toMatch(/never compute/i);
    expect(c).toMatch(/post id/i);
    expect(buildSystemPrompt({ body: "Hi", kind: "analyst", language: "en" })).toContain(c);
  });

  it("is tried on a small account in the admin one-shot test", () => {
    for (const language of ["en", "ar"] as const) expect(sampleInput("analyst", language)).toContain("<account_data>");
  });
});

describe("parseAccountCheck", () => {
  const checked = {
    status: "checked", reason: null, platform: "instagram", handle: "sahel_smile", readAt: "2026-12-15T10:00:00.000Z",
    summary: "A steady account", findings: [{ text: "Reels lead", postIds: ["1"] }], postsPerWeek: 3,
    formats: [{ format: "reel", posts: 4, medianEngagement: 120 }], figures: [{ key: "followers", value: 4200, period: "now" }], missing: [], dropped: 0, tools: [{ name: "list_recent_posts", ok: true, chars: 900 }],
  };

  it("reads a saved check", () => {
    expect(parseAccountCheck(checked)).toEqual(checked);
    expect(parseAccountCheck({ ...checked, status: "skipped", reason: "expired", summary: null, findings: [], postsPerWeek: null, formats: [] })).not.toBeNull();
  });

  it("rejects a wrong status, reason or platform, and anything that is not a check", () => {
    expect(parseAccountCheck({ ...checked, status: "done" })).toBeNull();
    expect(parseAccountCheck({ ...checked, reason: "because" })).toBeNull();
    expect(parseAccountCheck({ ...checked, platform: "tiktok" })).toBeNull();
    expect(parseAccountCheck(null)).toBeNull();
    expect(parseAccountCheck("checked")).toBeNull();
  });

  it("accepts what the shared page gets: only the keys the section shows, none of the step's internals", () => {
    const shared = {
      status: "checked",
      platform: "instagram",
      handle: "sahel",
      readAt: "2026-12-15T10:00:00.000Z",
      summary: "Summary",
      findings: [{ text: "Reels lead" }],
      postsPerWeek: 1.4,
      formats: [{ format: "reel", posts: 3, medianEngagement: 120 }],
    };
    expect(parseAccountCheck(shared)).toEqual({
      ...shared,
      reason: null,
      findings: [{ text: "Reels lead", postIds: [] }],
      figures: [],
      missing: [],
      dropped: 0,
      tools: [],
    });
  });

  it("accepts a check whose posting rate is absent or null (not known)", () => {
    const without: Record<string, unknown> = { ...checked };
    delete without.postsPerWeek;
    expect(parseAccountCheck(without)?.postsPerWeek).toBeNull();
    expect(parseAccountCheck({ ...checked, postsPerWeek: null })?.postsPerWeek).toBeNull();
  });
});
