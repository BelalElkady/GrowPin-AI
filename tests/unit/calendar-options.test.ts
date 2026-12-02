import { describe, expect, it } from "vitest";
import { calendarOutputFor, cannedOutput, jsonSchemaFor } from "@/lib/ai/schemas";
import { buildSystemPrompt } from "@/lib/ai/contract";
import { calendarGaps, hasPosts, mergePosts, plannedSlots, type CalendarPost } from "@/lib/reports/calendar";
import {
  ALL_FIELDS,
  calendarOptions,
  channelName,
  parseCalendarOptions,
  postCount,
  postFields,
  scheduleDates,
  type CalendarOptions,
} from "@/lib/reports/calendar-options";

const options = (patch: Partial<CalendarOptions> = {}): CalendarOptions => ({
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
  it("needs a platform, a length, a pace and a language, and nothing unknown", () => {
    expect(calendarOptions.safeParse(options()).success).toBe(true);
    for (const bad of [{ platforms: [] }, { platforms: ["tiktok"] }, { length: "1y" }, { per_week: 7 }, { language: "fr" }, { extra: 1 }])
      expect(calendarOptions.safeParse({ ...options(), ...bad }).success, JSON.stringify(bad)).toBe(false);
    expect(parseCalendarOptions(null)).toBeNull();
    expect(parseCalendarOptions({ length: "1m" })).toBeNull();
  });

  it("settles how many posts there are", () => {
    expect(postCount(options({ length: "2w", per_week: 2 }))).toBe(4);
    expect(postCount(options({ length: "1m", per_week: 3 }))).toBe(12);
    expect(postCount(options({ length: "3m", per_week: 3 }))).toBe(36);
    expect(postCount(options({ length: "3m", per_week: 4 }))).toBe(48);
  });

  it("dates the posts from the day after the run, on the same weekdays each week", () => {
    // 2 December 2026 is a Wednesday; three a week post on Tuesday, Thursday and Saturday.
    expect(scheduleDates(options({ length: "2w" }), "2026-12-02")).toEqual(["2026-12-03", "2026-12-05", "2026-12-08", "2026-12-10", "2026-12-12", "2026-12-15"]);
    expect(scheduleDates(options({ length: "2w", per_week: 2 }), "2026-12-01")).toEqual(["2026-12-05", "2026-12-08", "2026-12-12", "2026-12-15"]);
    expect(scheduleDates(options({ length: "3m", per_week: 4 }), "2026-12-31")).toHaveLength(48);
  });

  it("names the channels chosen", () => {
    expect(channelName(options())).toBe("Instagram & Facebook + LinkedIn");
    expect(channelName(options({ platforms: ["linkedin"] }))).toBe("LinkedIn");
  });

  it("asks for only what was chosen", () => {
    const small = postFields(options({ platforms: ["linkedin"], language: "ar", designer_notes: false, image_prompts: false }));
    expect(small.sort()).toEqual(["caption_linkedin_ar", "category", "cta", "format", "hashtags_ar", "on_screen_ar", "pillar", "pinned_comment_ar"]);
    const english = postFields(options({ language: "en" }));
    expect(english).toContain("pinned_comment_en");
    expect(english).toContain("visual_direction");
    expect(english).toContain("image_prompt");
    expect(english.filter((f) => f.endsWith("_ar"))).toEqual([]);
    expect(postFields(options()).sort()).toEqual([...ALL_FIELDS].sort());
  });

  it("gives the writer a strict answer shape and instructions with those fields alone", () => {
    const fields = postFields(options({ platforms: ["linkedin"], language: "en", image_prompts: false }));
    const item = (jsonSchemaFor("calendar", fields).schema as { properties: { posts: { items: { required: string[] } } } }).properties.posts.items;
    expect(item.required.sort()).toEqual(["ref", "idea", ...fields].sort());
    const parsed = calendarOutputFor(fields).parse(cannedOutput("calendar"));
    expect(Object.keys(parsed.posts[0]).sort()).toEqual(["idea", "ref", ...fields].sort());
    const prompt = buildSystemPrompt({ body: "B", kind: "calendar", language: "en", calendarFields: fields });
    expect(prompt).toContain('"caption_linkedin_en"');
    for (const unwanted of ['"caption_social_en"', '"image_prompt"', '"caption_linkedin_ar"']) expect(prompt).not.toContain(unwanted);
  });
});

describe("posts for the chosen calendar", () => {
  const o = options({ length: "2w", per_week: 2, platforms: ["linkedin"], language: "en", designer_notes: false, image_prompts: false });
  const entry = (i: number) => ({ date: "2020-01-01", channel: "TikTok", format: `F${i}`, topic: `T${i}` });
  const planned = (n: number) => plannedSlots(o, "2026-12-01", [{ agent: "content_social", data: { data: { calendar: Array.from({ length: n }, (_, i) => entry(i)) } } }]);

  it("keeps the dates, channel and number settled whatever the specialist listed", () => {
    for (const n of [0, 2, 9]) {
      const slots = planned(n);
      expect(slots.map((s) => s.date)).toEqual(["2026-12-05", "2026-12-08", "2026-12-12", "2026-12-15"]);
      expect(new Set(slots.map((s) => s.channel))).toEqual(new Set(["LinkedIn"]));
    }
    expect(planned(2).map((s) => s.topic)).toEqual(["T0", "T1", "", ""]);
  });

  it("checks and keeps only the chosen fields", () => {
    const fields = postFields(o);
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
