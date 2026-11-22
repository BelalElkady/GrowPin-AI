import zlib from "node:zlib";
import { describe, expect, it } from "vitest";
import { extractPdfText, MAX_PDF_CHARS } from "@/lib/files/parse-pdf";
import { buildPdf, HELVETICA, stream, type Part } from "./fixtures/make-pdfs";

// pdf.js drops glyphs that fall outside the page, so a long report needs a big page and many lines
// at a tiny font size: `lines` lines of 20,000 characters each (about 11,000 points wide at 1 pt).
function longPages(pages: number, lines: number): Buffer {
  const kids = Array.from({ length: pages }, (_, i) => `${4 + i} 0 R`).join(" ");
  const objs: Part[] = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`, HELVETICA];
  for (let i = 0; i < pages; i++) {
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 14400 14400] /Contents ${4 + pages + i} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
  }
  for (let p = 0; p < pages; p++) {
    const text = "a".repeat(20_000);
    let content = "BT /F1 1 Tf\n";
    for (let l = 0; l < lines; l++) content += `1 0 0 1 0 ${14_000 - l * 2} Tm (${text}) Tj\n`;
    content += "ET";
    objs.push(stream("/Filter /FlateDecode", zlib.deflateSync(Buffer.from(content, "latin1"))));
  }
  return buildPdf(objs);
}

describe("PDF text cap", () => {
  it("reads a long report: past the character cap the text is cut, not failed", async () => {
    // Three pages of 500,000 characters each: the cap (1.2M) is crossed on the third page.
    const r = await extractPdfText(longPages(3, 25));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.pages).toBe(3);
    expect(r.text.length).toBeGreaterThanOrEqual(MAX_PDF_CHARS);
    expect(r.text.length).toBeLessThan(MAX_PDF_CHARS + 600_000);
  }, 60_000);

  it("a PDF under the cap is read completely", async () => {
    const r = await extractPdfText(longPages(2, 25));
    expect(r).toMatchObject({ ok: true, pages: 2 });
    expect(r.ok && r.text.replace(/\s/g, "").length).toBe(2 * 25 * 20_000);
  }, 60_000);
});
