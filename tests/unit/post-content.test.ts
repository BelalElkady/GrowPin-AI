import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { INTERNAL_FIELDS, POST_STATUSES, editableFields, postIssues } from "@/lib/posts/content";
import { ALL_FIELDS } from "@/lib/reports/calendar-options";
import { limitCounts } from "@/lib/reports/channels";

const MIGRATION = readFileSync("supabase/migrations/20261222000200_posts.sql", "utf8");

describe("post statuses", () => {
  it("are exactly the database's", () => {
    const list = /status in \(([^)]*)\)\)/.exec(MIGRATION)![1];
    expect([...POST_STATUSES]).toEqual([...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]));
  });
});

describe("editableFields", () => {
  it("lists the topic, the parts per language in guide order, the neutral parts and the visual direction", () => {
    expect(editableFields("instagram", "both")).toEqual([
      "topic",
      "on_screen_ar",
      "caption_ar",
      "hashtags_ar",
      "pinned_comment_ar",
      "on_screen_en",
      "caption_en",
      "hashtags_en",
      "pinned_comment_en",
      "category",
      "pillar",
      "format",
      "cta",
      "visual_direction",
    ]);
  });

  it("keeps one language", () => {
    expect(editableFields("blog", "ar")).toEqual([
      "topic",
      "title_ar",
      "meta_description_ar",
      "slug_ar",
      "focus_keyword_ar",
      "body_ar",
      "category",
      "pillar",
      "format",
      "cta",
      "visual_direction",
    ]);
    expect(editableFields("tiktok", "en")).toContain("sound");
  });
});

describe("INTERNAL_FIELDS", () => {
  it("are the parts the client never sees", () => {
    expect([...INTERNAL_FIELDS]).toEqual(["category", "pillar", "visual_direction", "aspect_ratio", "image_prompt"]);
  });

  it("are exactly what the database leaves out of the client's page", () => {
    const page = readFileSync("supabase/migrations/20261222000500_approvals.sql", "utf8");
    const list = /'content', r\.content - array\[([^\]]*)\]/.exec(page)![1];
    expect([...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1])).toEqual([...INTERNAL_FIELDS]);
  });

  it("leave format, call to action and sound with the post", () => {
    const shown = editableFields("tiktok", "en").filter((f) => !(INTERNAL_FIELDS as readonly string[]).includes(f));
    expect(shown).toEqual(expect.arrayContaining(["format", "cta", "sound", "caption_en"]));
  });
});

describe("postIssues", () => {
  it("accepts a 2,200 character Instagram caption and refuses 2,201", () => {
    expect(postIssues("instagram", "en", { caption_en: "a".repeat(2200) })).toEqual([]);
    expect(postIssues("instagram", "en", { caption_en: "a".repeat(2201) })).toEqual([
      { kind: "limit", field: "caption_en", got: 2201, max: 2200, unit: "chars" },
    ]);
  });

  it("reports the caption missing in either language of a post in both", () => {
    expect(postIssues("instagram", "both", { caption_ar: "مرحبا", caption_en: "  " })).toEqual([{ kind: "empty", field: "caption_en" }]);
    expect(postIssues("instagram", "both", {})).toEqual([
      { kind: "empty", field: "caption_ar" },
      { kind: "empty", field: "caption_en" },
    ]);
  });

  it("checks each post of an X thread", () => {
    const issues = postIssues("x", "en", { caption_en: `short\n\n${"a".repeat(281)}\n\n${"b".repeat(100)}` });
    expect(issues).toEqual([{ kind: "limit", field: "caption_en", got: 281, max: 280, unit: "chars" }]);
  });

  it("needs a blog's body, not a caption", () => {
    expect(postIssues("blog", "ar", { title_ar: "عنوان", body_ar: "" })).toEqual([{ kind: "empty", field: "body_ar" }]);
    expect(postIssues("blog", "ar", { body_ar: "نص" })).toEqual([]);
  });
});

describe("limitCounts", () => {
  it("counts every limited part, zero when empty and the longest post of a thread", () => {
    const counts = limitCounts("x", { caption_en: `${"a".repeat(10)}\n\n${"b".repeat(30)}` });
    expect(counts.find((c) => c.field === "caption_en")).toEqual({ field: "caption_en", got: 30, max: 280, unit: "chars", pieces: 2 });
    expect(counts.find((c) => c.field === "caption_ar")).toEqual({ field: "caption_ar", got: 0, max: 280, unit: "chars", pieces: 0 });
  });
});

describe("the database's content keys", () => {
  it("are the topic and every written part except the two old caption parts", () => {
    const named = /e\.key not in \(([^)]*)\)/.exec(MIGRATION)![1];
    const perLanguage = /e\.key !~ '\^\(([^)]*)\)_\(ar\|en\)\$'/.exec(MIGRATION)![1];
    const allowed = [
      ...[...named.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]),
      ...perLanguage.split("|").flatMap((p) => [`${p}_ar`, `${p}_en`]),
    ];
    const expected = ["topic", ...ALL_FIELDS.filter((f) => !/^caption_(social|linkedin)_/.test(f))];
    expect(allowed.sort()).toEqual(expected.sort());
  });
});
