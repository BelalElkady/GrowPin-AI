import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { buildBlogDocument } from "@/lib/docx/blog-document";
import { blogDocumentLabels } from "@/lib/docx/labels";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";

const article = (date: string, n: number) => ({
  date,
  channel: "Blog",
  format: "Guide",
  topic: `T${n}`,
  channel_key: "blog" as const,
  category: "engagement" as const,
  title_ar: `عنوان ${n}`,
  meta_description_ar: "وصف",
  slug_ar: `guide-${n}`,
  focus_keyword_ar: "كلمة",
  body_ar: "مقدمة\n\n## قسم\n\n- نقطة\n\n### فرعي\n\nنص **مهم**.",
  title_en: `TITLE-${n}`,
  meta_description_en: "About it.",
  slug_en: `guide-${n}`,
  focus_keyword_en: "keyword",
  body_en: "Intro\n\n## Section\n\n1. One\n2. Two\n\n### Sub\n\nText **bold**.",
});

async function xml(language: "en" | "ar", items = [article("2027-01-05", 1), article("2027-01-12", 2)]) {
  const bytes = await buildBlogDocument({
    language,
    title: "Nile Dental · Content calendar",
    narrative: "What the calendar does.",
    items,
    labels: blogDocumentLabels(language === "ar" ? ar : en),
  });
  const zip = await JSZip.loadAsync(bytes);
  return zip.file("word/document.xml")!.async("string");
}
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe("the blog document", () => {
  it("puts each article on its own page with real headings", async () => {
    const doc = await xml("en", [article("2027-01-05", 1), article("2027-01-12", 2)].map((a) => ({ ...a, title_ar: undefined, body_ar: undefined })) as never);
    expect(count(doc, /w:pageBreakBefore/g)).toBe(2);
    expect(doc).toContain('w:val="Heading1"');
    expect(doc).toContain('w:val="Heading2"');
    expect(doc).toContain('w:val="Heading3"');
    expect(doc).toContain("What the calendar does.");
    expect(doc).toContain("guide-2");
  });

  it("gives each article the featured-image prompt that was asked for", async () => {
    const doc = await xml("en", [{ ...article("2027-01-05", 1), image_prompt: "PROMPT-TEXT" }] as never);
    expect(count(doc, /PROMPT-TEXT/g)).toBe(2);
    expect(doc).toContain("Featured-image prompt");
  });

  it("groups both languages and lays Arabic out right to left", async () => {
    const doc = await xml("ar");
    expect(count(doc, /w:pageBreakBefore/g)).toBe(4);
    expect(doc).toContain("<w:bidi/>");
    // In the schedule and then the articles, every Arabic title comes before the English ones.
    const body = doc.slice(doc.indexOf("w:pageBreakBefore"));
    expect(body.indexOf("عنوان 2")).toBeLessThan(body.indexOf("TITLE-1"));
  });
});
