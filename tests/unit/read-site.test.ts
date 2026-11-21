import { afterEach, describe, expect, it, vi } from "vitest";
import { GuardError } from "@/lib/website/guard";
import { MAX_BYTES, MAX_PAGES, readSite } from "@/lib/website/read-site";

afterEach(() => vi.unstubAllEnvs());

const html = (body: string, type = "text/html; charset=utf-8", status = 200) =>
  new Response(body, { status, headers: { "content-type": type } });
const redirect = (to: string, status = 302) =>
  new Response(null, { status, headers: { location: to } });
const now = () => new Date("2026-11-21T10:00:00.000Z");

function stub(map: Record<string, () => Response | Promise<Response>>) {
  const calls: string[] = [];
  const fn = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    void init;
    const h = map[url];
    if (!h) return new Response("nf", { status: 404, headers: { "content-type": "text/html" } });
    return h();
  });
  return { fetch: fn as unknown as typeof fetch, calls, fn };
}

const failing = (e: unknown) =>
  (async () => {
    throw e;
  }) as unknown as typeof fetch;

describe("readSite", () => {
  it("reads at most MAX_PAGES pages including the start page", async () => {
    const links = Array.from({ length: 7 }, (_, i) => `<a href="/p${i}">p${i}</a>`).join("");
    const map: Record<string, () => Response> = {
      "https://nile.com/": () => html(`<title>Home</title>${links}`),
    };
    for (let i = 0; i < 7; i++) map[`https://nile.com/p${i}`] = () => html(`<title>P${i}</title><p>page ${i}</p>`);
    const s = stub(map);
    const r = await readSite("https://nile.com/", { fetch: s.fetch, now });
    expect(MAX_PAGES).toBe(5);
    expect(r.ok && r.pages.length).toBe(5);
    expect(s.calls.length).toBe(5);
    if (r.ok) {
      expect(r.pages[0]).toEqual({ url: "https://nile.com/", fetchedAt: "2026-11-21T10:00:00.000Z" });
      expect(r.text.startsWith("# Home (https://nile.com/)\n")).toBe(true);
      expect(r.text).toContain("# P0 (https://nile.com/p0)\nP0 page 0");
    }
  });

  it("sends a fixed user agent, Accept html, no cookies or auth, manual redirects", async () => {
    const s = stub({ "https://nile.com/": () => html("<p>x</p>") });
    await readSite("https://nile.com/", { fetch: s.fetch, now });
    const init = s.fn.mock.calls[0][1] as RequestInit;
    expect(init.redirect).toBe("manual");
    expect(init.method).toBe("GET");
    expect(init.credentials).toBe("omit");
    const h = new Headers(init.headers);
    expect(h.get("accept")).toBe("text/html");
    expect(h.get("user-agent")).toMatch(/^GrowPin/);
    expect(h.get("cookie")).toBeNull();
    expect(h.get("authorization")).toBeNull();
  });

  it("refuses a start redirect to an internal address", async () => {
    const s = stub({ "https://nile.com/": () => redirect("http://169.254.169.254/") });
    expect(await readSite("https://nile.com/", { fetch: s.fetch, now })).toEqual({ ok: false, error: "blocked" });
    expect(s.calls).toEqual(["https://nile.com/"]);
  });

  it("skips a later page that redirects to a private address, keeping the others", async () => {
    const s = stub({
      "https://nile.com/": () => html('<a href="/a">a</a><a href="/b">b</a><p>home</p>'),
      "https://nile.com/a": () => redirect("http://10.0.0.1/admin"),
      "https://nile.com/b": () => html("<p>bee</p>"),
    });
    const r = await readSite("https://nile.com/", { fetch: s.fetch, now });
    expect(r.ok && r.pages.map((p) => p.url)).toEqual(["https://nile.com/", "https://nile.com/b"]);
    expect(s.calls).not.toContain("http://10.0.0.1/admin");
  });

  it("follows a start-page redirect off-site when it stays public http(s), and uses it as the site", async () => {
    const s = stub({
      "https://nile.com/": () => redirect("https://www.nile-shop.example/home"),
      "https://www.nile-shop.example/home": () =>
        html('<a href="/menu">m</a><a href="https://nile.com/x">x</a><p>shop</p>'),
      "https://www.nile-shop.example/menu": () => html("<p>menu</p>"),
      "https://nile.com/x": () => html("<p>original site</p>"),
    });
    const r = await readSite("https://nile.com/", { fetch: s.fetch, now });
    expect(r.ok && r.pages.map((p) => p.url)).toEqual([
      "https://www.nile-shop.example/home",
      "https://www.nile-shop.example/menu",
    ]);
    expect(s.calls).not.toContain("https://nile.com/x");
  });

  it("refuses a start redirect to a non-http scheme, credentials or a bad port", async () => {
    for (const to of ["file:///etc/passwd", "http://u:p@evil.example/", "http://evil.example:8080/", "ftp://x/"]) {
      const s = stub({ "https://nile.com/": () => redirect(to) });
      expect(await readSite("https://nile.com/", { fetch: s.fetch, now })).toEqual({ ok: false, error: "blocked" });
    }
  });

  it("skips a later page that redirects off-site", async () => {
    const s = stub({
      "https://nile.com/": () => html('<a href="/a">a</a><p>home</p>'),
      "https://nile.com/a": () => redirect("https://elsewhere.example/"),
    });
    const r = await readSite("https://nile.com/", { fetch: s.fetch, now });
    expect(r.ok && r.pages.length).toBe(1);
    expect(s.calls).not.toContain("https://elsewhere.example/");
  });

  it("stops after 5 redirect hops", async () => {
    const map: Record<string, () => Response> = {};
    for (let i = 0; i < 10; i++) map[`https://nile.com/${i === 0 ? "" : i}`] = () => redirect(`/${i + 1}`);
    const s = stub(map);
    expect(await readSite("https://nile.com/", { fetch: s.fetch, now })).toEqual({ ok: false, error: "unreachable" });
    expect(s.calls.length).toBe(6); // the first request plus 5 hops
  });

  it("ignores meta refresh", async () => {
    const s = stub({
      "https://nile.com/": () =>
        html('<meta http-equiv="refresh" content="0;url=http://127.0.0.1/"><p>x</p>'),
    });
    const r = await readSite("https://nile.com/", { fetch: s.fetch, now });
    expect(r.ok).toBe(true);
    expect(s.calls).toEqual(["https://nile.com/"]);
  });

  it("start page problems end the read with the reason", async () => {
    const one = (r: () => Response) => readSite("https://nile.com/", { fetch: stub({ "https://nile.com/": r }).fetch, now });
    expect(await one(() => html("%PDF", "application/pdf"))).toEqual({ ok: false, error: "not_html" });
    expect(await one(() => new Response(new Uint8Array([1])))).toEqual({ ok: false, error: "not_html" });
    expect(await one(() => html("x".repeat(MAX_BYTES + 1)))).toEqual({ ok: false, error: "too_large" });
    expect(await one(() => html("nope", "text/html", 500))).toEqual({ ok: false, error: "unreachable" });
    expect(await one(() => html("<script>x</script>"))).toEqual({ ok: false, error: "no_text" });
  });

  it("maps thrown errors", async () => {
    const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
    const go = (e: unknown) => readSite("https://nile.com/", { fetch: failing(e), now });
    expect(await go(abort)).toEqual({ ok: false, error: "timeout" });
    expect(await go(new GuardError())).toEqual({ ok: false, error: "blocked" });
    expect(await go(new TypeError("fetch failed", { cause: new GuardError() }))).toEqual({ ok: false, error: "blocked" });
    expect(await go(new TypeError("fetch failed"))).toEqual({ ok: false, error: "unreachable" });
  });

  it("refuses an unsafe start URL without fetching", async () => {
    const s = stub({});
    for (const u of ["http://127.0.0.1/", "http://localhost:3000/", "file:///etc/passwd", "http://[::1]/", "nonsense", "http://2130706433/"]) {
      expect(await readSite(u, { fetch: s.fetch, now })).toEqual({ ok: false, error: "blocked" });
    }
    expect(s.calls).toEqual([]);
  });

  it("times a request out", async () => {
    vi.useFakeTimers();
    try {
      const hang = (async (_u: unknown, init?: RequestInit) =>
        new Promise((_res, rej) => {
          init?.signal?.addEventListener("abort", () => rej(Object.assign(new Error("a"), { name: "AbortError" })));
        })) as unknown as typeof fetch;
      const p = readSite("https://nile.com/", { fetch: hang, now });
      await vi.advanceTimersByTimeAsync(8_001);
      expect(await p).toEqual({ ok: false, error: "timeout" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("times out a body that never finishes", async () => {
    vi.useFakeTimers();
    try {
      const slow = (async (_u: unknown, init?: RequestInit) => {
        const stream = new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode("<p>hi"));
            init?.signal?.addEventListener("abort", () => c.error(Object.assign(new Error("a"), { name: "AbortError" })));
          },
        });
        return new Response(stream, { headers: { "content-type": "text/html" } });
      }) as unknown as typeof fetch;
      const p = readSite("https://nile.com/", { fetch: slow, now });
      await vi.advanceTimersByTimeAsync(8_001);
      expect(await p).toEqual({ ok: false, error: "timeout" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("caps the combined text", async () => {
    const big = "<p>" + "word ".repeat(400_000) + "</p>";
    const s = stub({ "https://nile.com/": () => html(big) });
    const r = await readSite("https://nile.com/", { fetch: s.fetch, now });
    expect(r.ok && r.text.length).toBeLessThanOrEqual(500_000);
  });

  it("visits each page once", async () => {
    const s = stub({
      "https://nile.com/": () => html('<a href="/">self</a><a href="/a#x">a</a><a href="/a">a</a><p>h</p>'),
      "https://nile.com/a": () => html("<p>a</p>"),
    });
    await readSite("https://nile.com/", { fetch: s.fetch, now });
    expect(s.calls).toEqual(["https://nile.com/", "https://nile.com/a"]);
  });
});
