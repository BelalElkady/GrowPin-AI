import { describe, expect, it } from "vitest";
import { articleIssues, CHANNELS, channelGuide, entryParts, limitIssues } from "@/lib/reports/channels";

const words = (n: number, word = "word") => Array.from({ length: n }, () => word).join(" ");

describe("channel guides", () => {
  it("gives every channel a guide with audience, tone, formats and parts", () => {
    for (const c of CHANNELS) {
      const g = channelGuide(c);
      expect(g.key).toBe(c);
      for (const text of [g.name, g.audience, g.tone, g.formats.length, g.parts.length, g.rules.length]) expect(text).toBeTruthy();
    }
  });

  it("leaves hashtags and comments out of a blog, which has a body and a call to action", () => {
    const g = channelGuide("blog");
    expect(g.kind).toBe("blog");
    expect(g.pinned).toBe(false);
    expect(g.parts).toContain("body");
    expect(g.parts).not.toContain("hashtags");
    expect(g.neutral).toContain("cta");
  });
});

describe("limits", () => {
  it("checks each post of an X thread, not the whole thread", () => {
    expect(limitIssues("x", { caption_en: `${"a".repeat(200)}\n\n${"b".repeat(281)}` })).toEqual([
      { field: "caption_en", got: 281, max: 280, unit: "chars" },
    ]);
    expect(limitIssues("x", { caption_en: `${"a".repeat(200)}\n\n${"b".repeat(200)}` })).toEqual([]);
  });

  it("caps Instagram at five hashtags", () => {
    expect(limitIssues("instagram", { hashtags_en: "#a #b #c #d #e #f" })).toEqual([
      { field: "hashtags_en", got: 6, min: 3, max: 5, unit: "tags" },
    ]);
  });

  it("counts YouTube tags by commas", () => {
    expect(limitIssues("youtube", { hashtags_en: "a, b, c" })).toEqual([]);
    expect(limitIssues("youtube", { hashtags_en: "a, b" })).toEqual([{ field: "hashtags_en", got: 2, min: 3, max: 8, unit: "tags" }]);
  });

  it("checks every snap's text", () => {
    expect(limitIssues("snapchat", { on_screen_ar: `قصير\n${words(13, "كلمة")}` })).toEqual([
      { field: "on_screen_ar", got: 13, max: 12, unit: "words" },
    ]);
  });

  it("says nothing about a part that is not there", () => {
    expect(limitIssues("instagram", {})).toEqual([]);
  });
});

describe("articles", () => {
  const body = (n: number) => `${words(10)} marketing audit\n\n## One\n\n## Two\n\n## Three\n\n${words(n)}`;
  const article = { title_en: "A marketing audit guide", focus_keyword_en: "Marketing Audit", body_en: body(780) };

  it("accepts an article of the right length with its headings and keyword", () => {
    expect(articleIssues(article, "en", 800)).toEqual([]);
  });

  it("checks an article's length, headings and keyword", () => {
    expect(articleIssues({ ...article, body_en: body(485) }, "en", 800).join(" ")).toMatch(/500.*800|800.*500/);
    expect(articleIssues({ ...article, body_en: `marketing audit\n\n## One\n\n## Two\n\n${words(790)}` }, "en", 800).join(" ")).toContain("heading");
    expect(articleIssues({ ...article, title_en: "A guide" }, "en", 800).join(" ")).toContain("keyword");
    expect(articleIssues({ ...article, body_en: `${words(10)}\n\nmarketing audit\n\n## A\n\n## B\n\n## C\n\n${words(780)}` }, "en", 800).join(" ")).toContain("first paragraph");
  });
});

describe("the parts an entry shows", () => {
  const plan = { date: "2026-12-15", channel: "x", format: "f", topic: "t" };
  const fields = (e: Record<string, unknown>) => entryParts(e).map((p) => p.field);

  it("shows an old entry's parts in the old order", () => {
    expect(fields({ ...plan, caption_linkedin_ar: "y", caption_social_en: "x" })).toEqual(["caption_social_en", "caption_linkedin_ar"]);
  });

  it("follows the channel's order, each language together with its part", () => {
    const entry = { ...plan, channel_key: "tiktok", cta: "Go", caption_en: "c", script_en: "s", on_screen_en: "h", on_screen_ar: "هـ", sound: "beat" };
    expect(fields(entry)).toEqual(["on_screen_ar", "on_screen_en", "script_en", "caption_en", "cta", "sound"]);
  });
});
