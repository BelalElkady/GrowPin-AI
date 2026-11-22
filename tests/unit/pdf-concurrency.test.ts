import { describe, expect, it } from "vitest";
import { extractPdfText, MAX_CONCURRENT_READERS, pdfReaders } from "@/lib/files/parse-pdf";
import { pagesPdf } from "./fixtures/make-pdfs";

describe("PDF reader concurrency", () => {
  it("never runs more reader processes than the limit, and still reads every file", async () => {
    let peak = 0;
    const sampler = setInterval(() => {
      peak = Math.max(peak, pdfReaders.active);
    }, 2);
    try {
      const results = await Promise.all(
        Array.from({ length: 8 }, (_, i) => extractPdfText(pagesPdf([`File ${i} page one`, `File ${i} page two`]))),
      );
      results.forEach((r, i) => expect(r).toEqual({ ok: true, pages: 2, text: `File ${i} page one\nFile ${i} page two` }));
    } finally {
      clearInterval(sampler);
    }
    expect(peak).toBeGreaterThan(0);
    expect(peak).toBeLessThanOrEqual(MAX_CONCURRENT_READERS);
    expect(pdfReaders.active).toBe(0);
    expect(pdfReaders.queued).toBe(0);
  }, 60_000);
});
