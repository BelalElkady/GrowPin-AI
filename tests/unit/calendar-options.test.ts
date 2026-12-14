import { describe, expect, it } from "vitest";
import { calendarOutputFor, cannedOutput, jsonSchemaFor } from "@/lib/ai/schemas";
import { buildSystemPrompt } from "@/lib/ai/contract";
import { calendarGaps, hasPosts, mergePosts, plannedSlots, type CalendarPost } from "@/lib/reports/calendar";
import {
  calendarOptions,
  calendarSpec,
  channelName,
  LEGACY_FIELDS,
  legacyCalendarOptions,
  legacyPostFields,
  parseCalendarOptions,
  parseLegacyCalendarOptions,
  postCount,
  postFields,
  scheduleDates,
  type CalendarOptions,
  type LegacyCalendarOptions,
} from "@/lib/reports/calendar-options";

const social = (patch: Partial<CalendarOptions> = {}): CalendarOptions => ({
  channel: "instagram",
  audience: "",
  length: "1m",
  per_week: 3,
  article_length: null,
  language: "both",
  designer_notes: false,
  image_prompts: false,
  summary: false,
  review: true,
  ...patch,
});
const blog = (patch: Partial<CalendarOptions> = {}) => social({ channel: "blog", per_week: 1, article_length: "short", ...patch });

const old = (patch: Partial<LegacyCalendarOptions> = {}): LegacyCalendarOptions => ({
  platforms: ["instagram_facebook", "linkedin"],
  length: "1m",
  per_week: 3,
  language: "both",
  designer_notes: true,
  image_prompts: true,
  summary: false,
  review: true,
  ...patch,
});

describe("a content calendar's required answers", () => {
  const ok = (o: unknown) => calendarOptions.safeParse(o).success;

  it("needs a channel, a length, a pace and a language, and nothing unknown", () => {
    expect(ok(social())).toBe(true);
    expect(ok(blog())).toBe(true);
    for (const bad of [{ channel: "pinterest" }, { channel: undefined }, { length: "1y" }, { per_week: 7 }, { language: "fr" }, { extra: 1 }])
      expect(ok({ ...social(), ...bad }), JSON.stringify(bad)).toBe(false);
    expect(parseCalendarOptions(null)).toBeNull();
    expect(parseCalendarOptions({ length: "1m" })).toBeNull();
  });

  it("refuses a blog with designer notes, three a week or no article length", () => {
    expect(ok(blog({ designer_notes: true }))).toBe(false);
    expect(ok(blog({ per_week: 3 }))).toBe(false);
    expect(ok(blog({ article_length: null }))).toBe(false);
  });

  it("refuses a social calendar with one a week or an article length", () => {
    expect(ok(social({ per_week: 1 }))).toBe(false);
    expect(ok(social({ article_length: "short" }))).toBe(false);
  });

  it("refuses an audience note over 500 characters", () => {
    expect(ok(social({ audience: "a".repeat(500) }))).toBe(true);
    expect(ok(social({ audience: "a".repeat(501) }))).toBe(false);
  });

  it("settles how many posts there are", () => {
    expect(postCount(social({ length: "2w", per_week: 2 }))).toBe(4);
    expect(postCount(social({ length: "3m", per_week: 4 }))).toBe(48);
    expect(postCount(blog({ length: "1m", per_week: 2 }))).toBe(8);
  });

  it("dates the posts from the day after the run, on the same weekdays each week", () => {
    // 2 December 2026 is a Wednesday; three a week post on Tuesday, Thursday and Saturday.
    expect(scheduleDates(social({ length: "2w" }), "2026-12-02")).toEqual(["2026-12-03", "2026-12-05", "2026-12-08", "2026-12-10", "2026-12-12", "2026-12-15"]);
    expect(scheduleDates(social({ length: "2w", per_week: 2 }), "2026-12-01")).toEqual(["2026-12-05", "2026-12-08", "2026-12-12", "2026-12-15"]);
    expect(scheduleDates(social({ length: "3m", per_week: 4 }), "2026-12-31")).toHaveLength(48);
  });

  it("dates one article a week on Tuesdays", () => {
    expect(scheduleDates({ length: "2w", per_week: 1 }, "2026-12-14")).toEqual(["2026-12-15", "2026-12-22"]);
  });

  it("asks for the channel's parts in the chosen languages", () => {
    const tiktok = postFields(social({ channel: "tiktok" }));
    expect(tiktok).toEqual(expect.arrayContaining(["script_ar", "script_en", "on_screen_en", "sound", "cta", "pinned_comment_ar"]));
    expect(tiktok).not.toContain("pinned_comment_en");
    const x = postFields(social({ channel: "x", language: "en" }));
    expect(x.sort()).toEqual(["caption_en", "category", "cta", "format", "hashtags_en", "pillar", "pinned_comment_en"]);
    expect(postFields(social({ designer_notes: true, image_prompts: true }))).toEqual(expect.arrayContaining(["visual_direction", "aspect_ratio", "image_prompt"]));
    expect(postFields(social({ channel: "snapchat" }))).not.toContain("pinned_comment_ar");
  });

  it("writes a blog in both languages as one article per language per date", () => {
    const spec = calendarSpec(blog({ length: "2w" }), "2026-12-14")!;
    const batches = spec.batches([1, 2]);
    expect(batches.map((b) => [b.refs, b.language])).toEqual([[[1], "ar"], [[1], "en"], [[2], "ar"], [[2], "en"]]);
    expect(batches[0].fields).toEqual(expect.arrayContaining(["category", "pillar", "body_ar", "title_ar", "slug_ar"]));
    expect(batches[1].fields).not.toContain("category");
    expect(batches[1].fields).not.toContain("body_ar");
    expect(spec).toMatchObject({ writer: "article_writer", words: 800, channel: "blog", channelName: "Blog", count: 2 });
    expect(calendarSpec(blog({ article_length: "long" }), "2026-12-14")!.words).toBe(1500);
    const english = calendarSpec(blog({ language: "en", length: "2w" }), "2026-12-14")!.batches([1, 2]);
    expect(english.map((b) => b.language)).toEqual(["en", "en"]);
    expect(english[0].fields).toContain("category");
  });

  it("writes social posts four to a step with the calendar writer", () => {
    const spec = calendarSpec(social({ length: "2w", audience: "Clinic owners" }), "2026-12-14")!;
    expect(spec).toMatchObject({ writer: "calendar_writer", words: null, count: 6, audience: "Clinic owners", channelName: "Instagram" });
    expect(spec.batches([1, 2, 3, 4, 5, 6]).map((b) => b.refs)).toEqual([[1, 2, 3, 4], [5, 6]]);
  });
});

describe("old answers", () => {
  it("need a platform, and are not accepted as new ones", () => {
    expect(legacyCalendarOptions.safeParse(old()).success).toBe(true);
    for (const bad of [{ platforms: [] }, { platforms: ["tiktok"] }, { per_week: 1 }])
      expect(legacyCalendarOptions.safeParse({ ...old(), ...bad }).success, JSON.stringify(bad)).toBe(false);
    expect(parseCalendarOptions(old())).toBeNull();
    expect(parseLegacyCalendarOptions(social())).toBeNull();
  });

  it("names the channels chosen", () => {
    expect(channelName(old())).toBe("Instagram & Facebook + LinkedIn");
    expect(channelName(old({ platforms: ["linkedin"] }))).toBe("LinkedIn");
  });

  it("asks for only what was chosen", () => {
    const small = legacyPostFields(old({ platforms: ["linkedin"], language: "ar", designer_notes: false, image_prompts: false }));
    expect(small.sort()).toEqual(["caption_linkedin_ar", "category", "cta", "format", "hashtags_ar", "on_screen_ar", "pillar", "pinned_comment_ar"]);
    const english = legacyPostFields(old({ language: "en" }));
    expect(english).toContain("pinned_comment_en");
    expect(english.filter((f) => f.endsWith("_ar"))).toEqual([]);
    expect(legacyPostFields(old()).sort()).toEqual([...LEGACY_FIELDS].sort());
  });

  it("are resolved the old way", () => {
    const spec = calendarSpec(old(), "2026-12-14")!;
    expect(spec).toMatchObject({ channel: null, channelName: "Instagram & Facebook + LinkedIn", writer: "calendar_writer", words: null, count: 12 });
    expect(spec.fields).toContain("caption_linkedin_en");
    expect(spec.batches([1, 2, 3, 4, 5]).map((b) => b.refs)).toEqual([[1, 2, 3, 4], [5]]);
    expect(calendarSpec({}, "2026-12-14")).toBeNull();
  });
});

describe("the writer's answer shape", () => {
  it("holds those fields alone", () => {
    const fields = legacyPostFields(old({ platforms: ["linkedin"], language: "en", image_prompts: false }));
    const item = (jsonSchemaFor("calendar", fields).schema as { properties: { posts: { items: { required: string[] } } } }).properties.posts.items;
    expect(item.required.sort()).toEqual(["ref", "idea", ...fields].sort());
    const parsed = calendarOutputFor(fields).parse(cannedOutput("calendar"));
    expect(Object.keys(parsed.posts[0]).sort()).toEqual(["idea", "ref", ...fields].sort());
    const prompt = buildSystemPrompt({ body: "B", kind: "calendar", language: "en", calendarFields: fields });
    expect(prompt).toContain('"caption_linkedin_en"');
    for (const unwanted of ['"caption_social_en"', '"image_prompt"', '"caption_linkedin_ar"']) expect(prompt).not.toContain(unwanted);
  });
});

describe("posts for an old calendar", () => {
  const o = old({ length: "2w", per_week: 2, platforms: ["linkedin"], language: "en", designer_notes: false, image_prompts: false });
  const entry = (i: number) => ({ date: "2020-01-01", channel: "TikTok", format: `F${i}`, topic: `T${i}` });
  const planned = (n: number) => plannedSlots(calendarSpec(o, "2026-12-01")!, [{ agent: "content_social", data: { data: { calendar: Array.from({ length: n }, (_, i) => entry(i)) } } }]);

  it("keeps the dates, channel and number settled whatever the specialist listed", () => {
    for (const n of [0, 2, 9]) {
      const slots = planned(n);
      expect(slots.map((s) => s.date)).toEqual(["2026-12-05", "2026-12-08", "2026-12-12", "2026-12-15"]);
      expect(new Set(slots.map((s) => s.channel))).toEqual(new Set(["LinkedIn"]));
    }
    expect(planned(2).map((s) => s.topic)).toEqual(["T0", "T1", "", ""]);
  });

  it("checks and keeps only the chosen fields", () => {
    const fields = legacyPostFields(o);
    const slots = planned(4).slice(0, 2);
    const written = slots.map((s) => ({ ...calendarOutputFor(fields).parse(cannedOutput("calendar")).posts[0], ref: s.ref, category: s.category, pinned_comment_en: s.category === "lead_generation" ? "Comment YES" : "" })) as CalendarPost[];
    expect(calendarGaps(slots, written, fields)).toEqual([]);
    expect(calendarGaps(slots, [{ ...written[0], caption_linkedin_en: "" }, written[1]], fields).join()).toContain("caption_linkedin_en is empty");
    expect(calendarGaps(slots, [written[0], { ...written[1], pinned_comment_en: "" }], fields).join()).toContain("pinned_comment_en");
    const merged = mergePosts(slots, written);
    expect(merged[0].caption_social_en).toBeUndefined();
    expect(merged[0].image_prompt).toBeUndefined();
    expect(merged[0].pinned_comment_en).toBe("");
    expect(merged[1].pinned_comment_en).toBe("Comment YES");
  });
});

describe("a calendar for LinkedIn alone", () => {
  it("still counts as written posts, so it is shown and can be downloaded", () => {
    const base = { date: "2027-01-03", channel: "LinkedIn", format: "Post", topic: "Idea" };
    for (const f of ["caption_linkedin_en", "caption_linkedin_ar"]) expect(hasPosts([{ ...base, [f]: "Copy" }]), f).toBe(true);
    expect(hasPosts([base])).toBe(false);
  });
});
