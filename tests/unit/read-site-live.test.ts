import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { fetch as undiciFetch } from "undici";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GuardError, fetchAgent } from "@/lib/website/guard";
import { MAX_BYTES, readSite } from "@/lib/website/read-site";

// A real HTTP server on 127.0.0.1 exercises the real fetch, the undici agents, manual redirects,
// the byte cap, decompression and the timeout end to end.

let server: Server;
let port = 0;
const hits: { url: string; headers: IncomingMessage["headers"] }[] = [];
let endlessSocket: import("node:net").Socket | null = null;
const sockets = new Set<import("node:net").Socket>();

const HTML = { "content-type": "text/html; charset=utf-8" };

function handler(req: IncomingMessage, res: ServerResponse) {
  hits.push({ url: req.url ?? "", headers: req.headers });
  switch (req.url) {
    case "/":
      res.writeHead(200, HTML).end('<title>Home</title><a href="/a">a</a><a href="/redir">r</a><a href="/off">o</a><p>home page</p>');
      return;
    case "/a":
      res.writeHead(200, HTML).end("<title>A</title><p>about us</p>");
      return;
    case "/redir":
      res.writeHead(302, { location: "/a" }).end();
      return;
    case "/off":
      res.writeHead(302, { location: `http://127.0.0.1:${port + 1}/secret` }).end();
      return;
    case "/json":
      res.writeHead(200, { "content-type": "application/json" }).end("{}");
      return;
    case "/endless": {
      endlessSocket = req.socket;
      res.writeHead(200, HTML);
      const chunk = Buffer.alloc(64 * 1024, "a");
      const timer = setInterval(() => {
        if (res.destroyed) return clearInterval(timer);
        res.write(chunk);
      }, 1);
      res.on("close", () => clearInterval(timer));
      return;
    }
    case "/bomb": {
      // About 3 KB on the wire, 3 MB once inflated.
      const body = gzipSync(Buffer.from("<p>" + "a".repeat(MAX_BYTES + 1024 * 1024) + "</p>"));
      res.writeHead(200, { ...HTML, "content-encoding": "gzip", "content-length": body.length }).end(body);
      return;
    }
    case "/stall":
      res.writeHead(200, HTML);
      res.write("<p>started");
      return; // never ends
    case "/hang":
      return; // never responds
    default:
      res.writeHead(404, HTML).end("nf");
  }
}

beforeAll(async () => {
  server = createServer(handler);
  server.on("connection", (s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  port = (server.address() as AddressInfo).port;
});

afterAll(async () => {
  for (const s of sockets) s.destroy();
  await new Promise((r) => server.close(r));
});

afterEach(() => {
  hits.length = 0;
  vi.unstubAllEnvs();
});

const allow = () => {
  vi.stubEnv("GROWPIN_PRODUCTION", "");
  vi.stubEnv("WEBSITE_FETCH_ALLOW_HOSTS", `127.0.0.1:${port}`);
};
const base = () => `http://127.0.0.1:${port}`;

describe("readSite against a real local server", () => {
  it("refuses the loopback server when it is not allow-listed, without connecting", async () => {
    vi.stubEnv("WEBSITE_FETCH_ALLOW_HOSTS", "");
    expect(await readSite(`${base()}/`)).toEqual({ ok: false, error: "blocked" });
    expect(hits).toEqual([]);
  });

  it("ignores the allow-list on a production host", async () => {
    vi.stubEnv("GROWPIN_PRODUCTION", "1");
    vi.stubEnv("WEBSITE_FETCH_ALLOW_HOSTS", `127.0.0.1:${port}`);
    expect(await readSite(`${base()}/`)).toEqual({ ok: false, error: "blocked" });
    expect(hits).toEqual([]);
  });

  it("the guarded agent refuses a hostname that resolves to loopback", async () => {
    // Bypasses checkedUrl on purpose: this is the DNS layer on its own.
    let caught: unknown;
    try {
      await undiciFetch(`http://localhost:${port}/`, { dispatcher: fetchAgent });
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(TypeError);
    expect((caught as { cause?: unknown }).cause).toBeInstanceOf(GuardError);
    expect(hits).toEqual([]);
  });

  it("reads pages, follows an in-site redirect and refuses a redirect to a non-allowed port", async () => {
    allow();
    const r = await readSite(`${base()}/`);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.pages.map((p) => p.url)).toEqual([`${base()}/`, `${base()}/a`]);
    expect(r.text).toContain("home page");
    expect(r.text).toContain("about us");
    // /off redirected to another port that is not allow-listed: nothing was requested there.
    expect(hits.map((h) => h.url)).toContain("/off");
    expect(hits.every((h) => !h.url.includes("secret"))).toBe(true);
    const h = hits[0].headers;
    expect(h["user-agent"]).toMatch(/^GrowPin/);
    expect(h.accept).toBe("text/html");
    expect(h.cookie).toBeUndefined();
    expect(h.authorization).toBeUndefined();
  });

  it("an allowed host still has to serve text/html", async () => {
    allow();
    expect(await readSite(`${base()}/json`)).toEqual({ ok: false, error: "not_html" });
  });

  it("aborts a body that never stops past the byte cap", async () => {
    allow();
    endlessSocket = null;
    expect(await readSite(`${base()}/endless`)).toEqual({ ok: false, error: "too_large" });
    // The client must have dropped the connection, not just stopped reading.
    const socket = endlessSocket as import("node:net").Socket | null;
    expect(socket).not.toBeNull();
    for (let i = 0; i < 100 && !socket?.destroyed; i++) await new Promise((r) => setTimeout(r, 20));
    expect(socket?.destroyed).toBe(true);
  });

  it("applies the cap to the decompressed stream (small gzip body, huge inflation)", async () => {
    allow();
    expect(await readSite(`${base()}/bomb`)).toEqual({ ok: false, error: "too_large" });
  });

  it("times out a server that stalls mid-body or never answers", { timeout: 20_000 }, async () => {
    allow();
    const [stall, hang] = await Promise.all([readSite(`${base()}/stall`), readSite(`${base()}/hang`)]);
    expect(stall).toEqual({ ok: false, error: "timeout" });
    expect(hang).toEqual({ ok: false, error: "timeout" });
  });
});
