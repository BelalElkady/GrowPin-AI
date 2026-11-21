import { describe, expect, it } from "vitest";
import { cleanText } from "@/lib/clean-text";
import { GuardError, checkedUrl } from "@/lib/website/guard";
import { MAX_TEXT_CHARS, readSite } from "@/lib/website/read-site";

const now = () => new Date("2026-11-21T10:00:00.000Z");
const page = (body: BodyInit, type = "text/html") =>
  new Response(body, { headers: { "content-type": type } });
const one = (body: BodyInit, type?: string) =>
  readSite("https://nile.com/", { fetch: (async () => page(body, type)) as unknown as typeof fetch, now });
const bytes = (...b: number[]) => new Uint8Array(b);
const ascii = (s: string) => new TextEncoder().encode(s);
const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
// "marhaba" in windows-1256
const MARHABA_1256 = bytes(0xe3, 0xd1, 0xcd, 0xc8, 0xc7);

describe("cleanText", () => {
  it("strips NUL, cuts without splitting a surrogate pair and repairs lone surrogates", () => {
    expect(cleanText("a\u0000b", 10)).toBe("ab");
    expect(cleanText("ab😀", 3)).toBe("ab"); // the pair would straddle the cut
    expect(cleanText("ab😀", 4)).toBe("ab😀");
    expect(cleanText("a\ud83db\ude00c", 10)).toBe("a�b�c");
  });
});

describe("readSite text hygiene", () => {
  it("strips NUL from title and body", async () => {
    const r = await one("<title>Ni\u0000le</title><p>fresh\u0000 food</p>");
    expect(r.ok && r.text).toBe("# Nile (https://nile.com/)\nNile fresh food");
    expect(r.ok && r.text.includes("\u0000")).toBe(false);
  });
  it("a page of only NULs has no text", async () => {
    expect(await one("<p>\u0000\u0000</p>")).toEqual({ ok: false, error: "no_text" });
  });
  it("does not split a surrogate pair at the 500,000 cut", async () => {
    const heading = "# (https://nile.com/)\n";
    // put a pair exactly across the cut: the 500,000th character is a high surrogate
    const filler = "a".repeat(MAX_TEXT_CHARS - heading.length - 1);
    const r = await one(`<p>${filler}\u{1F600}tail</p>`);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.text.length).toBeLessThanOrEqual(MAX_TEXT_CHARS);
    expect(r.text.isWellFormed()).toBe(true);
    expect(r.text.endsWith("a")).toBe(true);
  });
  it("repairs lone surrogates in the page", async () => {
    const r = await one("<p>x\ud83dy \ude00z</p>");
    expect(r.ok && r.text.isWellFormed()).toBe(true);
    expect(r.ok && r.text).toContain("x�y");
  });
});

describe("readSite charset", () => {
  const doc = (head: string) => concat(ascii(`<html><head>${head}</head><body><p>`), MARHABA_1256, ascii("</p></body></html>"));
  it("honours a meta charset when the header has none", async () => {
    const r = await one(doc('<meta charset="windows-1256">'));
    expect(r.ok && r.text).toContain("مرحبا");
  });
  it("honours meta http-equiv Content-Type, case-insensitively", async () => {
    const r = await one(doc('<META HTTP-EQUIV="Content-Type" CONTENT="text/html; CHARSET=Windows-1256">'));
    expect(r.ok && r.text).toContain("مرحبا");
  });
  it("honours the header charset alone", async () => {
    const r = await one(doc(""), "text/html; charset=windows-1256");
    expect(r.ok && r.text).toContain("مرحبا");
  });
  it("the header wins over a conflicting meta", async () => {
    const r = await one(doc('<meta charset="iso-8859-1">'), "text/html; charset=windows-1256");
    expect(r.ok && r.text).toContain("مرحبا");
  });
  it("falls back to UTF-8 for unknown labels and when nothing is declared", async () => {
    const u = await one('<meta charset="no-such-charset"><p>café</p>');
    expect(u.ok && u.text).toContain("café");
    const h = await one("<p>café</p>", "text/html; charset=bogus");
    expect(h.ok && h.text).toContain("café");
  });
  it("a UTF-8 byte-order mark wins over declarations", async () => {
    const body = concat(bytes(0xef, 0xbb, 0xbf), new TextEncoder().encode('<meta charset="windows-1256"><p>café</p>'));
    const r = await one(body, "text/html; charset=windows-1256");
    expect(r.ok && r.text).toContain("café");
  });
  it("ignores a declaration past the first 1024 bytes", async () => {
    const body = concat(ascii(`<p>${"x".repeat(1100)}</p><meta charset="windows-1256"><p>caf`), new TextEncoder().encode("é</p>"));
    const r = await one(body);
    expect(r.ok && r.text).toContain("café");
  });
});

describe("URL lengths", () => {
  it("refuses a start URL longer than 2048 characters as blocked", async () => {
    const long = "https://nile.com/" + "a".repeat(2040);
    expect(() => checkedUrl(long)).toThrow(GuardError);
    expect(await readSite(long, { fetch: (async () => page("<p>x</p>")) as unknown as typeof fetch })).toEqual({
      ok: false,
      error: "blocked",
    });
    expect(() => checkedUrl("https://nile.com/" + "a".repeat(2000))).not.toThrow();
  });
  it("skips links longer than 2048 characters and keeps pages small enough for the database", async () => {
    const calls: string[] = [];
    const longLink = "/" + "b".repeat(2100);
    const nearMax = (i: number) => "/" + String(i) + "c".repeat(2000);
    const home = `<a href="${longLink}">x</a>` + [1, 2, 3, 4, 5].map((i) => `<a href="${nearMax(i)}">y</a>`).join("") + "<p>home</p>";
    const fetchFn = (async (u: string) => {
      calls.push(u);
      return page(u === "https://nile.com/" ? home : "<p>sub</p>");
    }) as unknown as typeof fetch;
    const r = await readSite("https://nile.com/", { fetch: fetchFn, now });
    expect(calls.some((c) => c.includes("b".repeat(2100)))).toBe(false);
    expect(r.ok && r.pages.length).toBe(5);
    if (r.ok) {
      expect(r.pages.every((p) => p.url.length <= 2048)).toBe(true);
      expect(JSON.stringify(r.pages).length).toBeLessThan(65536);
    }
  });
});
