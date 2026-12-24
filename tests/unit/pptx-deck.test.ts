import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { cannedOutput } from "@/lib/ai/schemas";
import { buildDeck, type DeckInput } from "@/lib/pptx/deck";
import { deckLabels } from "@/lib/pptx/labels";
import { calendarSkeleton, mergePosts, type CalendarPost } from "@/lib/reports/calendar";
import { emptyReport, parseReportData } from "@/lib/reports/model";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";

const data = parseReportData({ data: cannedOutput("consolidator") })!;

const input = (patch: Partial<DeckInput> = {}): DeckInput => ({
  language: "en",
  brand: { displayName: "Nile Digital", primaryColor: "#1F7A8C", accentColor: "#F5A623", contactLine: "hello@nile.example", footerText: "Confidential", logo: null },
  clientName: "Nile Dental",
  title: "90-day lead generation plan",
  date: "2 December 2026",
  narrative: "Summary first.\n\n## Plan\n\n- **First** step\n- Second step\n\n| Channel | Share |\n|---|---|\n| Search | 40% |",
  data,
  appendices: [],
  labels: deckLabels(en),
  ...patch,
});

async function open(bytes: Uint8Array) {
  const zip = await JSZip.loadAsync(bytes);
  const names = Object.keys(zip.files);
  const read = async (re: RegExp) => (await Promise.all(names.filter((n) => re.test(n)).sort().map((n) => zip.file(n)!.async("string")))).join("\n");
  const slideFiles = names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
  const slides = await read(/^ppt\/slides\/slide\d+\.xml$/);
  // The text of every run on every slide, in order.
  const text = [...slides.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(" | ");
  return { count: slideFiles.length, slides, text, read, names };
}

describe("PowerPoint report", () => {
  it("carries the report: cover, figures, narrative, charts, roadmap, calendar and limitations", async () => {
    const deck = await open(await buildDeck(input()));
    for (const s of ["Nile Dental", "90-day lead generation plan", "Monthly leads now", "320", "6,000 USD", "Summary first.", "First", "Search", "Lead funnel", "Fix call tracking", "Implants explained", "Ad costs may rise", "Cost per lead needs an ad account export"])
      expect(deck.text, s).toContain(s);
    expect(deck.count).toBeGreaterThanOrEqual(8);
    expect(deck.names.filter((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n))).toHaveLength(3);
  });

  it("lists the activities with their costs, results and the total against the budget", async () => {
    const deck = await open(await buildDeck(input({ data: { ...data, budget: { value: 3000, currency: "EGP" } } })));
    for (const s of ["Activities", "Launch search ads", "900 EGP (Estimate)", "180 leads (Target)", "— (Needs data)", "3-12", "Activity costs", "2,550 EGP", "Budget for the whole plan", "3,000 EGP"])
      expect(deck.text, s).toContain(s);
    // Ten activities and the total do not fit on one slide.
    expect(deck.text).toContain("Activities (continued)");
    const none = await open(await buildDeck(input({ data: { ...data, activities: [] } })));
    expect(none.text).not.toContain("Activity costs");
  });

  it("tags figures as a client reads them and never as the agency does", async () => {
    const edited = { ...data, metrics: [{ ...data.metrics[0], origin: "edited" as const }, data.metrics[2], data.metrics[3]] };
    const deck = await open(await buildDeck(input({ data: edited })));
    expect(deck.text).toContain("Estimate");
    expect(deck.text).toContain("Needs data");
    expect(deck.text).not.toMatch(/Assumption \||Edited/);
    expect(deck.text).toContain("Ad account export");
  });

  it("is the agency's own file, with no GrowPin branding", async () => {
    const deck = await open(await buildDeck(input()));
    const props = await deck.read(/^docProps\/.*\.xml$/);
    expect(props).toContain("Nile Digital");
    expect(props + deck.slides).not.toMatch(/GrowPin|PptxGenJS/);
    expect(deck.text).toContain("Confidential");
  });

  it("never draws a missing figure as zero: such a chart becomes a table with a dash", async () => {
    const chart = { type: "bar" as const, title: "Gaps", series: [{ name: "Leads", origin: "unknown" as const, points: [{ label: "A", value: 5 }, { label: "B", value: null }] }] };
    const deck = await open(await buildDeck(input({ data: { ...emptyReport(), charts: [chart] }, narrative: "" })));
    expect(deck.names.filter((n) => /^ppt\/charts\/chart\d+\.xml$/.test(n))).toHaveLength(0);
    expect(deck.text).toContain("—");
  });

  it("splits a long narrative over several slides", async () => {
    const long = "## Long\n\n" + Array.from({ length: 40 }, (_, i) => `- Point number ${i + 1} with enough words to fill a line on a slide`).join("\n");
    const deck = await open(await buildDeck(input({ narrative: long, data: null })));
    expect(deck.count).toBeGreaterThanOrEqual(4);
    expect(deck.text).toContain("Point number 40");
  });

  it("adds the specialists' sections only when asked", async () => {
    const without = await open(await buildDeck(input()));
    expect(without.text).not.toContain("Specialist detail");
    const withThem = await open(await buildDeck(input({ appendices: [{ title: "Paid media", narrative: "Specialist detail" }] })));
    expect(withThem.text).toContain("Paid media");
    expect(withThem.text).toContain("Specialist detail");
  });

  it("builds an Arabic report right to left", async () => {
    const deck = await open(await buildDeck(input({ language: "ar", labels: deckLabels(ar), narrative: "## الخطة\n\n- زيادة 20% خلال 3-5 أسابيع", data: { ...emptyReport(), roadmap: [{ workstream: "التتبع", item: "إصلاح التتبع", start_week: 1, end_week: 3, owner: "analytics", depends_on: null }] } })));
    expect(await deck.read(/^ppt\/presentation\.xml$/)).toContain('rtl="1"');
    expect(deck.slides).toContain('rtl="1"');
    expect(deck.slides).toContain('algn="r"');
    expect(deck.text).toContain("‎3-5‎");
    // Table columns run from the right: the first column is written last.
    expect(deck.text.indexOf("إصلاح التتبع")).toBeLessThan(deck.text.search(/\| التتبع(?: \||$)/));
  });

  it("runs Arabic chart categories from the right", async () => {
    const chart = { type: "bar" as const, title: "القنوات", series: [{ name: "الحصة", origin: "target" as const, points: [{ label: "بحث", value: 40 }, { label: "اجتماعي", value: 60 }] }] };
    const parts = async (language: "en" | "ar") =>
      (await open(await buildDeck(input({ language, data: { ...emptyReport(), charts: [chart] }, narrative: "" })))).read(/^ppt\/charts\/chart\d+\.xml$/);
    expect(await parts("ar")).toContain('val="maxMin"');
    expect(await parts("en")).not.toContain('val="maxMin"');
  });

  it("gives each written post its own slide, each language in its own direction", async () => {
    const post = (cannedOutput("calendar") as { posts: { ref: number }[] }).posts[0];
    const slots = calendarSkeleton([{ agent: "content_social", data: { data: { calendar: [
      { date: "2027-01-03", channel: "Instagram", format: "Reel", topic: "a" },
      { date: "2027-01-05", channel: "Instagram", format: "Reel", topic: "b" },
    ] } } }]);
    const calendar = mergePosts(slots, slots.map((s) => ({ ...(post as CalendarPost), ref: s.ref, category: s.category })));
    const plain = await open(await buildDeck(input({ data: { ...emptyReport(), calendar: slots.map((s) => ({ date: s.date, channel: s.channel, format: s.format, topic: s.topic })) }, narrative: "" })));
    const deck = await open(await buildDeck(input({ data: { ...emptyReport(), calendar }, narrative: "" })));
    expect(deck.count).toBe(plain.count + 2);
    for (const s of ["2027-01-05", "Myth-Busting", "Lead Generation", "Your website is often the first touchpoint with a client.", "احجز مكالمة / Book a call", "#Marketing #Web"])
      expect(deck.text, s).toContain(s);
    // An English deck still writes the Arabic copy right to left.
    expect(deck.slides).toContain('rtl="1"');
    expect(deck.text).toContain("‎3-5‎");
  });

  it("names no part the file does not hold", async () => {
    const zip = await JSZip.loadAsync(await buildDeck(input()));
    const types = await zip.file("[Content_Types].xml")!.async("string");
    const parts = [...types.matchAll(/PartName="\/([^"]+)"/g)].map((m) => m[1]);
    expect(parts.length).toBeGreaterThan(5);
    expect(parts.filter((p) => !zip.file(p))).toEqual([]);
  });

  it("keeps a bold word on the same bullet as the rest of its line", async () => {
    const deck = await open(await buildDeck(input({ narrative: "- **First** step\n- Second step", data: null })));
    const paragraphs = deck.slides.match(/<a:p>[\s\S]*?<\/a:p>/g)!.map((p) => [...p.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(""));
    expect(paragraphs).toContain("First step");
    expect(paragraphs).toContain("Second step");
  });

  it("gives a one-language post the whole slide", async () => {
    const calendar = [{ date: "2027-01-03", channel: "LinkedIn", format: "Post", topic: "Idea", category: "lead_generation" as const, pillar: "Tips", on_screen_en: "Hook", caption_linkedin_en: "Copy", pinned_comment_en: "Comment YES", cta: "Book a call" }];
    const deck = await open(await buildDeck(input({ data: { ...emptyReport(), calendar }, narrative: "" })));
    for (const shown of ["Copy", "Comment YES", "Book a call"]) expect(deck.text).toContain(shown);
    // The post's text box spans the body of the slide, not half of it, and starts at the margin.
    const body = deck.slides.split("<p:sp>").find((sp) => sp.includes("Comment YES"))!;
    expect(body).toContain(`cx="${Math.round((13.333 - 1.2) * 914400)}"`);
  });
});

describe("a calendar made for one channel", () => {
  const entry = (patch: Record<string, unknown>) => ({ date: "2027-01-05", channel: "Blog", format: "Guide", topic: "Idea", ...patch });
  const deckOf = async (calendar: Record<string, unknown>[]) => open(await buildDeck(input({ data: parseReportData({ data: { ...emptyReport(), calendar } })! })));

  it("shows a blog article's title and description, not its body", async () => {
    const deck = await deckOf([
      entry({ channel_key: "blog", title_en: "A marketing audit guide", meta_description_en: "Simple steps.", focus_keyword_en: "marketing audit", body_en: "THE-WHOLE-BODY" }),
    ]);
    for (const s of ["A marketing audit guide", "Simple steps.", "marketing audit", "Meta description"]) expect(deck.text, s).toContain(s);
    expect(deck.text).not.toContain("THE-WHOLE-BODY");
  });

  it("labels the parts as the channel names them", async () => {
    const deck = await deckOf([entry({ channel: "TikTok", channel_key: "tiktok", on_screen_en: "Stop scrolling", script_en: "Scene 1" })]);
    for (const s of ["Hook", "Stop scrolling", "Script", "Scene 1"]) expect(deck.text, s).toContain(s);
  });
});
