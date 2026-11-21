import { describe, expect, it } from "vitest";
import { extractPage } from "@/lib/website/extract";
import { MAX_BYTES, readSite } from "@/lib/website/read-site";

// Hostile pages must cost time and memory linear in their size. Each case goes through the whole
// page-processing path (readSite with a stubbed fetch) at the 2 MB response cap.

const fill = (n: number, s: string) => s.repeat(Math.ceil(n / s.length)).slice(0, n);
const N = MAX_BYTES;

const cases: Record<string, string> = {
  "unclosed div": fill(N, "<div>"),
  "unclosed span": fill(N, "<span>"),
  "unclosed p b i span": fill(N, "<p><b><i><span>x"),
  "closed deep nesting": fill(N / 2, "<div>") + fill(N / 2, "</div>"),
  "unclosed li / td": "<table>" + fill(N, "<tr><td>"),
  "anchors with the same href": fill(N, '<a href="/l">'),
  "anchors with unique hrefs": (() => {
    let s = "";
    for (let i = 0; s.length < N; i++) s += `<a href="/x${i}">y</a>`;
    return s;
  })(),
  "anchors to other sites": (() => {
    let s = "";
    for (let i = 0; s.length < N; i++) s += `<a href="https://o${i}.example/">y</a>`;
    return s;
  })(),
  "one million lt characters": "<p>x" + fill(N, "<"),
  "unterminated comment": "<p>x</p><!--" + fill(N, "-"),
  "unterminated script": "<p>x</p><script>" + fill(N, "a<b"),
  "unterminated attribute quote": "<p x=\"" + fill(N, "a='"),
  "attribute soup": "<p " + fill(N, 'a="\'') + ">",
  "unterminated entity": fill(N, "&amp"),
  "unterminated title": "<title>" + fill(N, "word "),
  "huge text": "<p>" + fill(N, "word  \n ") + "</p>",
};

const home = (html: string) =>
  (async () =>
    new Response(html, { headers: { "content-type": "text/html" } })) as unknown as typeof fetch;

describe("hostile pages", () => {
  for (const [name, whole] of Object.entries(cases)) {
    const html = whole.slice(0, N); // exactly at the response cap, so the page is processed, not refused
    it(`${name} is processed in linear time`, { timeout: 20_000 }, async () => {
      const t = performance.now();
      const r = await readSite("https://nile.com/", { fetch: home(html) });
      const ms = performance.now() - t;
      console.log(`HOSTILE ${name}: ${ms.toFixed(0)} ms, rss ${(process.memoryUsage().rss / 1048576).toFixed(0)} MB`);
      expect(r.ok || r.error === "no_text").toBe(true);
      expect(ms).toBeLessThan(1000);
    });
  }

  it("one million anchors cost bounded link work", { timeout: 20_000 }, () => {
    let html = "";
    for (let i = 0; i < 1_000_000; i++) html += `<a href="/p${i}">`;
    const t = performance.now();
    const r = extractPage(html, new URL("https://nile.com/"));
    const ms = performance.now() - t;
    console.log(`HOSTILE 1M anchors (${html.length} chars): ${ms.toFixed(0)} ms`);
    expect(r.links.length).toBeLessThanOrEqual(2000);
    expect(ms).toBeLessThan(1000);
  });
});
