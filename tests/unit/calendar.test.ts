import { describe, expect, it } from "vitest";
import { calendarOutput, cannedOutput, jsonSchemaFor } from "@/lib/ai/schemas";
import { parseStructured } from "@/lib/ai/structured";
import { calendarGaps, calendarSkeleton, hasPosts, mergePosts, monthlyMix, type CalendarPost, type CalendarSlot } from "@/lib/reports/calendar";
import { applyEdits, editsFromReport } from "@/lib/reports/edit";
import type { PostField } from "@/lib/reports/calendar-options";
import { emptyReport, parseReportData } from "@/lib/reports/model";

const entry = (date: string, topic: string) => ({ date, channel: "Instagram & Facebook + LinkedIn", format: "Reel", topic });
const output = (agent: string, calendar: unknown[]) => ({ agent, data: { narrative: "n", data: { calendar } } });
const dates = (n: number) => Array.from({ length: n }, (_, i) => `2027-${String(1 + Math.floor(i / 12)).padStart(2, "0")}-${String(1 + (i % 12) * 2).padStart(2, "0")}`);
const slots = (n: number) => calendarSkeleton([output("content_social", dates(n).map((d, i) => entry(d, `Topic ${i}`)))]);

const post = (slot: CalendarSlot, patch: Partial<CalendarPost> = {}): CalendarPost => ({
  ref: slot.ref,
  category: slot.category,
  pillar: "Myth-Busting",
  format: "Reel (IG/FB) + LinkedIn text post",
  idea: `Idea ${slot.ref}`,
  on_screen_ar: "موقعك بيبيع ولا بس موجود؟",
  on_screen_en: "Does your website sell, or just exist?",
  caption_social_ar: "فيه فرق كبير بين موقع شكله حلو وموقع بيبيع.",
  caption_social_en: "A site that looks nice is not a site that sells.",
  caption_linkedin_ar: "موقع الشركة غالبًا أول نقطة تواصل مع العميل.",
  caption_linkedin_en: "Your website is often the first touchpoint.",
  cta: "احجز مكالمة / Book a call",
  hashtags_ar: "#تسويق #مواقع",
  hashtags_en: "#Marketing #Web",
  pinned_comment_ar: slot.category === "lead_generation" ? "اكتب عايز في الكومنتات" : "",
  visual_direction: "Browser mock-up on a dark background",
  image_prompt: "A browser window on black, no text",
  aspect_ratio: "4:5 (feed) / 9:16 (Reel cover)",
  ...patch,
});

describe("content calendar plan", () => {
  it("numbers the specialist's entries in date order and splits them about 60/40", () => {
    const s = slots(36);
    expect(s).toHaveLength(36);
    expect(s.map((x) => x.ref)).toEqual(Array.from({ length: 36 }, (_, i) => i + 1));
    expect([...s].map((x) => x.date)).toEqual([...s].map((x) => x.date).sort());
    expect(s.filter((x) => x.category === "engagement")).toHaveLength(22);
    expect(s.filter((x) => x.category === "lead_generation")).toHaveLength(14);
  });

  it("takes the content specialist's calendar first, drops repeats and stops at 60", () => {
    const s = calendarSkeleton([
      output("creative", [entry("2027-01-01", "Creative's")]),
      output("content_social", [entry("2027-01-05", "B"), entry("2027-01-02", "A"), entry("2027-01-02", "a ")]),
    ]);
    expect(s.map((x) => x.topic)).toEqual(["A", "B"]);
    expect(calendarSkeleton([output("creative", [entry("2027-01-01", "Creative's")])])).toHaveLength(1);
    expect(slots(72)).toHaveLength(60);
    expect(calendarSkeleton([{ agent: "content_social", data: "not a report" }])).toEqual([]);
  });

  it("says exactly what is wrong with a batch of posts", () => {
    const [a, b] = slots(2);
    expect(calendarGaps([a, b], [post(a), post(b)])).toEqual([]);
    const gaps = calendarGaps([a, b], [post(a, { caption_social_ar: "English by mistake", on_screen_en: "one two three four five six seven eight nine ten eleven twelve thirteen" })]).join("\n");
    expect(gaps).toContain("post 2 is missing");
    expect(gaps).toContain("post 1: caption_social_ar must be in Arabic");
    expect(gaps).toContain("post 1: on_screen_en is too long");
    expect(calendarGaps([b], [post(b, { category: "lead_generation", pinned_comment_ar: "" })]).join()).toContain("pinned_comment_ar");
  });

  it("writes each post onto its date; only lead posts keep a pinned comment; unwritten dates stay", () => {
    const s = slots(3);
    const merged = mergePosts(s, [post(s[1]), post(s[0], { category: "engagement", pinned_comment_ar: "اكتب عايز" })]);
    expect(merged.map((m) => [m.date, m.topic])).toEqual([[s[0].date, "Idea 1"], [s[1].date, "Idea 2"], [s[2].date, "Topic 2"]]);
    expect(merged[0].pinned_comment_ar).toBe("");
    expect(merged[1].pinned_comment_ar).toBe("اكتب عايز في الكومنتات");
    expect(merged[0].channel).toBe("Instagram & Facebook + LinkedIn");
    expect(merged[2].caption_social_en).toBeUndefined();
    expect(hasPosts(merged)).toBe(true);
    expect(hasPosts(s.map((x) => entry(x.date, x.topic)))).toBe(false);
  });

  it("counts posts by month and category", () => {
    const s = slots(24);
    const mix = monthlyMix(mergePosts(s, s.map((x) => post(x))));
    expect(mix.map((m) => m.month)).toEqual(["2027-01", "2027-02"]);
    expect(mix.reduce((n, m) => n + m.total, 0)).toBe(24);
    expect(mix.every((m) => m.engagement + m.leadGeneration === m.total)).toBe(true);
  });
});

describe("content calendar in a saved report", () => {
  const s = slots(2);
  const calendar = mergePosts(s, s.map((x) => post(x)));

  it("keeps every post's text when the report is read and when the agency edits it", () => {
    const data = parseReportData({ data: { ...emptyReport(), calendar } })!;
    expect(data.calendar[0].caption_linkedin_en).toBe("Your website is often the first touchpoint.");
    const edited = applyEdits(data, editsFromReport(data));
    expect(edited.ok && edited.data.calendar[1].image_prompt).toBe("A browser window on black, no text");
  });

  it("asks the writer for a strict answer: every field required", () => {
    const schema = jsonSchemaFor("calendar").schema as { properties: { posts: { items: { required: string[]; properties: object } } } };
    const item = schema.properties.posts.items;
    expect(item.required.sort()).toEqual(Object.keys(item.properties).sort());
    expect(calendarOutput.safeParse(cannedOutput("calendar")).success).toBe(true);
    expect(parseStructured("calendar", JSON.stringify({ posts: [{ ref: 1 }] })).ok).toBe(false);
  });
});

describe("posts shaped for a channel", () => {
  const slot: CalendarSlot = { ref: 1, date: "2027-01-05", channel: "X", format: "Thread", topic: "T", category: "engagement" };
  const written = (patch: Record<string, unknown>) => ({ ref: 1, idea: "Idea", category: "engagement", ...patch }) as unknown as CalendarPost;
  const gaps = (channel: "x" | "tiktok" | "snapchat" | "blog", fields: PostField[], patch: Record<string, unknown>, extra: Partial<CalendarSlot> = {}) =>
    calendarGaps([{ ...slot, ...extra }], [written(patch)], fields, { channel, words: null, language: null }).join("; ");

  it("sends back an X thread post over 280 characters", () => {
    expect(gaps("x", ["caption_en"], { caption_en: `${"a".repeat(20)}\n\n${"b".repeat(291)}` })).toMatch(/post 1: caption_en is 291 chars, keep it to 280 \(each post of the thread\)/);
  });

  it("tells the writer how X posts are told apart", () => {
    expect(gaps("x", ["caption_en"], { caption_en: "a".repeat(291) })).toContain("separate posts with a blank line");
  });

  it("asks a pinned comment of whatever the writer called a lead post, and else of the planned one", () => {
    const lead = { category: "lead_generation" as const };
    expect(gaps("x", ["pinned_comment_en"], { category: "lead_generation", pinned_comment_en: "" })).toContain("needs pinned_comment_en");
    expect(gaps("x", ["pinned_comment_en"], { category: undefined, pinned_comment_en: "" }, lead)).toContain("needs pinned_comment_en");
    expect(gaps("x", ["pinned_comment_en"], { category: "engagement", pinned_comment_en: "" }, lead)).not.toContain("needs");
  });

  it("sends back an Arabic script written in English", () => {
    expect(gaps("tiktok", ["script_ar"], { script_ar: "Open on the shop door" })).toContain("script_ar must be in Arabic");
  });

  it("does not check a slug's or hashtags' direction", () => {
    expect(gaps("blog", ["slug_ar", "hashtags_ar"], { slug_ar: "seo-guide", hashtags_ar: "#SEO" })).toBe("");
  });

  it("asks no pinned comment of a Snapchat lead post", () => {
    expect(gaps("snapchat", ["caption_en"], { category: "lead_generation", caption_en: "Swipe up" }, { category: "lead_generation" })).toBe("");
  });

  it("checks an article's length and headings", () => {
    const out = calendarGaps([slot], [written({ body_en: "Too short" })], ["body_en"], { channel: "blog", words: 800, language: "en" }).join("; ");
    expect(out).toContain("post 1: body_en is 2 words");
    expect(out).toContain("heading");
  });

  it("merges the Arabic and English article of one date", () => {
    const merged = mergePosts(
      [slot],
      [written({ title_ar: "عنوان", body_ar: "نص", category: "engagement" }), { ref: 1, idea: "Other", title_en: "Title", body_en: "Body" } as unknown as CalendarPost],
      "blog",
    );
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ channel_key: "blog", topic: "Idea", category: "engagement", title_ar: "عنوان", body_ar: "نص", title_en: "Title", body_en: "Body" });
  });

  it("counts article bodies and generic captions as written posts", () => {
    const base = { date: "2027-01-03", channel: "Blog", format: "Guide", topic: "Idea" };
    for (const f of ["caption_en", "caption_ar", "body_en", "body_ar"]) expect(hasPosts([{ ...base, [f]: "Copy" }]), f).toBe(true);
  });

  it("keeps the channel and every part of a saved entry", () => {
    const entry = { date: "2027-01-03", channel: "X", format: "Post", topic: "Idea", channel_key: "x", caption_en: "Copy", script_ar: "نص", sound: "beat" };
    const report = parseReportData({ data: { ...emptyReport(), calendar: [entry] } });
    expect(report?.calendar[0]).toEqual(entry);
  });
});
