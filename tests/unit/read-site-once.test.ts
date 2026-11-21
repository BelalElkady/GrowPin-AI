import { describe, expect, it, vi } from "vitest";

const calls: string[] = [];
vi.mock("@/lib/website/extract", async (orig) => {
  const real = await orig<typeof import("@/lib/website/extract")>();
  return {
    ...real,
    extractPage: (html: string, base?: URL) => {
      calls.push(base?.href ?? "none");
      return real.extractPage(html, base);
    },
  };
});

import { readSite } from "@/lib/website/read-site";

describe("readSite parsing", () => {
  it("tokenizes every page exactly once (text and links from one pass)", async () => {
    const fetchFn = (async (u: string) =>
      new Response(u === "https://nile.com/" ? '<a href="/a">a</a><a href="/b">b</a><p>home</p>' : "<p>sub</p>", {
        headers: { "content-type": "text/html" },
      })) as unknown as typeof fetch;
    const r = await readSite("https://nile.com/", { fetch: fetchFn });
    expect(r.ok && r.pages.length).toBe(3);
    expect(calls).toEqual(["https://nile.com/", "https://nile.com/a", "https://nile.com/b"]);
  });
});
