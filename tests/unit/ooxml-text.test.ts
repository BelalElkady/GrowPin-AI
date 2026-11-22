import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { MAX_OOXML_CHARS, MAX_SLIDES } from "@/lib/files/ooxml-text";
import { extractDocumentText } from "@/lib/files/parse-document";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const MC = 'xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"';

async function docx(body: string): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    "_rels/.rels",
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="/word/main.xml"/></Relationships>',
  );
  zip.file("word/main.xml", `<?xml version="1.0"?><w:document ${W} ${MC}><w:body>${body}</w:body></w:document>`);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

async function pptx(slides: string[]): Promise<Uint8Array> {
  const zip = new JSZip();
  slides.forEach((s, i) =>
    zip.file(
      `ppt/slides/slide${i + 1}.xml`,
      `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:txBody>${s}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`,
    ),
  );
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

const p = (...runs: string[]) => `<w:p>${runs.map((r) => `<w:r>${r}</w:r>`).join("")}</w:p>`;
const t = (s: string) => `<w:t xml:space="preserve">${s}</w:t>`;
const text = async (bytes: Uint8Array, ext: "docx" | "pptx") => {
  const r = await extractDocumentText(bytes, ext);
  if (!r.ok) throw new Error(r.error);
  return r.text;
};

async function bounded<T>(run: () => Promise<T>, ms: number): Promise<T> {
  const before = process.memoryUsage();
  const t0 = performance.now();
  const out = await run();
  expect(performance.now() - t0).toBeLessThan(ms);
  const after = process.memoryUsage();
  expect(after.rss - before.rss).toBeLessThan(300 * 1024 * 1024);
  return out;
}

describe("Word text", () => {
  it("reads runs, paragraphs, breaks, tabs, tables and entities from the main part", async () => {
    const body =
      p(t("Brand "), t("guide")) +
      p(t("Line one"), "<w:br/>", t("line two"), "<w:tab/>", t("after tab")) +
      `<w:tbl><w:tr><w:tc>${p(t("A1"))}</w:tc><w:tc>${p(t("B1"))}</w:tc></w:tr><w:tr><w:tc>${p(t("A2"))}</w:tc><w:tc>${p(t("B2"))}</w:tc></w:tr></w:tbl>` +
      p(t("Fish &amp; chips &#x0645;&#1585;"));
    expect(await text(await docx(body), "docx")).toBe(
      "Brand guide\nLine one\nline two\tafter tab\nA1\tB1\nA2\tB2\nFish & chips مر",
    );
  });

  it("leaves out deleted text, moved-away text, field codes and compatibility fallbacks", async () => {
    const body =
      p(t("kept"), "<w:delText>deleted</w:delText>", '<w:instrText xml:space="preserve"> HYPERLINK "x" </w:instrText>') +
      `<w:moveFrom>${p(t("moved away"))}</w:moveFrom>` +
      `<w:ins>${p(t("inserted"))}</w:ins>` +
      `<mc:AlternateContent><mc:Choice Requires="wps">${p(t("box"))}</mc:Choice><mc:Fallback>${p(t("box"))}</mc:Fallback></mc:AlternateContent>`;
    expect(await text(await docx(body), "docx")).toBe("kept\ninserted\nbox");
  });

  it("reads Arabic", async () => {
    expect(await text(await docx(p(t("دليل العلامة")) + p(t("مرحبا"))), "docx")).toBe("دليل العلامة\nمرحبا");
  });

  it("reads a 19.5 MB document.xml (a 60 KB zip) linearly, stopping at the text cap", async () => {
    const para = p(t("word"));
    const bytes = await docx(para.repeat(Math.floor((19.5 * 1024 * 1024) / para.length)));
    expect(bytes.length).toBeLessThan(120_000);
    const out = await bounded(() => text(bytes, "docx"), 2000);
    expect(out.length).toBeGreaterThan(1_000_000);
    expect(out.length).toBeLessThanOrEqual(MAX_OOXML_CHARS); // ~2.6M characters were there
  });

  it("refuses deep nesting quickly", async () => {
    const bytes = await docx(p(t("x")) + "<w:sdt><w:sdtContent>".repeat(300_000));
    expect(await bounded(() => extractDocumentText(bytes, "docx"), 1000)).toEqual({ ok: false, error: "corrupt" });
  });
});

describe("PowerPoint text", () => {
  it("reads slides in number order, a line per paragraph, runs joined, with the slide count", async () => {
    const slides = Array.from({ length: 11 }, (_, i) => `<a:p><a:r><a:t>Slide </a:t></a:r><a:r><a:t>${i + 1}</a:t></a:r></a:p><a:p><a:r><a:t>note</a:t></a:r><a:br/><a:r><a:t>end</a:t></a:r></a:p>`);
    const r = await extractDocumentText(await pptx(slides), "pptx");
    expect(r).toMatchObject({ ok: true, pages: 11 });
    expect(r.ok && r.text.startsWith("Slide 1\nnote\nend\n\nSlide 2\nnote")).toBe(true);
    expect(r.ok && r.text.indexOf("Slide 2\n")).toBeLessThan(r.ok ? r.text.indexOf("Slide 10\n") : 0);
  });

  it("refuses a 20 MB slide of unclosed <a:t tags in well under a second", async () => {
    const bytes = await pptx(["<a:t ".repeat(Math.floor((20 * 1024 * 1024) / 5))]);
    expect(await bounded(() => extractDocumentText(bytes, "pptx"), 1000)).toEqual({ ok: false, error: "corrupt" });
  });

  it("handles the review's 943-byte PPTX (400 KB of <a:t) in milliseconds", async () => {
    const zip = new JSZip();
    zip.file("ppt/slides/slide1.xml", "<a:t ".repeat(Math.floor((400 * 1024) / 5)));
    const bytes = await zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
    expect(await bounded(() => extractDocumentText(bytes, "pptx"), 200)).toEqual({ ok: false, error: "corrupt" });
  });

  it(`takes ${MAX_SLIDES} slides, and calls more an unsupported size`, async () => {
    const many = Array.from({ length: MAX_SLIDES + 1 }, () => "<a:p><a:r><a:t>s</a:t></a:r></a:p>");
    expect(await extractDocumentText(await pptx(many), "pptx")).toEqual({ ok: false, error: "unsupported" });
  });
});
