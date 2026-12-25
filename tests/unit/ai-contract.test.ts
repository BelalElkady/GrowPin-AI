import { describe, expect, it } from "vitest";
import { buildSystemPrompt, CALENDAR_LANGUAGE_RULE, LANGUAGE_RULE, OUTPUT_CONTRACT } from "@/lib/ai/contract";
import { sampleInput } from "@/lib/ai/sample-input";
import { AGENT_KINDS, sourceRef } from "@/lib/ai/schemas";

describe("system prompt", () => {
  it.each(AGENT_KINDS)("appends the %s contract even when the body is one word", (kind) => {
    const p = buildSystemPrompt({ body: "Hi", kind, language: "en" });
    expect(p.startsWith("Hi")).toBe(true);
    expect(p).toContain(OUTPUT_CONTRACT[kind]);
    expect(p).toContain(kind === "calendar" ? CALENDAR_LANGUAGE_RULE.en : LANGUAGE_RULE.en);
  });

  it("lets a figure name a connected account as its source", () => {
    expect(buildSystemPrompt({ body: "Hi", kind: "consolidator", language: "en" })).toContain('"account"');
    expect(sourceRef.safeParse({ kind: "account", ref: "Instagram, 2026-12-24" }).success).toBe(true);
  });

  it("asks the calendar writer for both languages in an English or an Arabic run", () => {
    for (const language of ["en", "ar"] as const) {
      const p = buildSystemPrompt({ body: "Hi", kind: "calendar", language });
      expect(p).toContain('fields ending "_ar" are written in Arabic');
      expect(p).toContain('Fields ending "_en" are written in English');
      expect(p).not.toContain("write all prose");
    }
  });

  it("keeps the contract and the Arabic rule for an Arabic body", () => {
    const p = buildSystemPrompt({ body: "أنت خبير تسويق", kind: "specialist", language: "ar" });
    expect(p).toContain(OUTPUT_CONTRACT.specialist);
    expect(p).toContain(LANGUAGE_RULE.ar);
  });

  it("the en and ar rules differ and the ar rule names Modern Standard Arabic", () => {
    expect(LANGUAGE_RULE.en).not.toBe(LANGUAGE_RULE.ar);
    expect(LANGUAGE_RULE.ar).toContain("Modern Standard Arabic");
  });
});

describe("sampleInput", () => {
  const cases = AGENT_KINDS.flatMap((k) => (["en", "ar"] as const).map((l) => [k, l] as const));
  it.each(cases)("sampleInput(%s, %s) is non-empty and uses the fictional client only", (kind, language) => {
    const s = sampleInput(kind, language);
    expect(s.length).toBeGreaterThan(200);
    expect(s).toContain("Sahel Smile Dental");
  });

  it("the planner input lists the available agent keys", () => {
    expect(sampleInput("planner", "en")).toContain("paid_media");
  });
});

describe("the writer's contract for a channel", () => {
  const fields = ["category", "pillar", "format", "cta", "caption_en", "hashtags_en", "pinned_comment_en"] as const;
  const prompt = (channel?: "x" | "snapchat") => buildSystemPrompt({ body: "B", kind: "calendar", language: "en", calendarFields: fields, channel });

  it("gives the writer the channel's rules in place of the fixed ones", () => {
    expect(prompt("x")).toContain("280");
    expect(prompt("x")).not.toContain("5 to 8 hashtags");
    expect(prompt()).toContain("5 to 8 hashtags");
  });

  it("writes slugs and sound in English whatever the language", () => {
    expect(CALENDAR_LANGUAGE_RULE.ar).toMatch(/slug[\s\S]*English/);
  });
});
