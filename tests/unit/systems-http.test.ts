import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getJson, postJson, SystemFailure } from "@/worker/systems/http";

let server: Server;
let base: string;
let handler: RequestListener;
const headers = { authorization: "Bearer very-secret" };
const signal = new AbortController().signal;

beforeEach(async () => {
  server = createServer((req, res) => handler(req, res));
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
  base = `http://${host}`;
  vi.stubEnv("WEBSITE_FETCH_ALLOW_HOSTS", host);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});

async function codeOf(p: Promise<unknown>): Promise<string> {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  );
  expect(e).toBeInstanceOf(SystemFailure);
  expect(String((e as Error).stack) + JSON.stringify(e)).not.toMatch(/very-secret|127\.0\.0\.1/);
  return (e as SystemFailure).code;
}

describe("requests to a client's system", () => {
  it("sends json and reads json", async () => {
    let seen = "";
    handler = (req, res) => {
      req.on("data", (d) => (seen += d));
      req.on("end", () => res.setHeader("content-type", "application/json").end(`{"auth":"${req.headers.authorization}"}`));
    };
    expect(await postJson(new URL(base), { headers, body: { a: 1 }, signal })).toEqual({ auth: "Bearer very-secret" });
    expect(seen).toBe('{"a":1}');
  });

  it("does not follow a redirect, so the key goes nowhere else", async () => {
    let hits = 0;
    handler = (req, res) => {
      hits++;
      res.writeHead(302, { location: `${base}/other` }).end();
    };
    expect(await codeOf(getJson(new URL(base), { headers, signal }))).toBe("bad_answer");
    expect(hits).toBe(1);
  });

  it.each([
    [401, "key_refused"],
    [403, "access_missing"],
    [404, "bad_answer"],
    [429, "rate_limited"],
    [500, "unreachable"],
    [503, "unreachable"],
  ])("reads status %i as %s", async (status, code) => {
    handler = (_, res) => res.writeHead(status).end("very-secret");
    expect(await codeOf(getJson(new URL(base), { headers, signal }))).toBe(code);
  });

  it("refuses a page, broken json and a huge answer", async () => {
    handler = (_, res) => res.setHeader("content-type", "text/html").end("<html>Sign in</html>");
    expect(await codeOf(getJson(new URL(base), { headers, signal }))).toBe("bad_answer");
    handler = (_, res) => res.end('{"a":');
    expect(await codeOf(getJson(new URL(base), { headers, signal }))).toBe("bad_answer");
    handler = (_, res) => {
      const chunk = Buffer.alloc(1024 * 1024, 32);
      const more = () => {
        while (!res.destroyed && res.write(chunk));
        res.once("drain", more);
      };
      more();
    };
    expect(await codeOf(getJson(new URL(base), { headers, signal }))).toBe("bad_answer");
  });

  it("gives up on a silent system, and at once when it is told to stop", async () => {
    handler = () => {};
    expect(await codeOf(getJson(new URL(base), { headers, signal, timeoutMs: 50 }))).toBe("timeout");
    expect(await codeOf(getJson(new URL(base), { headers, signal: AbortSignal.timeout(50) }))).toBe("timeout");
  });

  it("goes only to public https addresses", async () => {
    vi.stubEnv("WEBSITE_FETCH_ALLOW_HOSTS", "");
    for (const u of [base, "http://example.com", "https://127.0.0.1", "https://10.0.0.5/x", "https://user:pw@example.com"])
      expect(await codeOf(getJson(new URL(u), { headers, signal })), u).toBe("blocked_address");
  });

  it("says when nothing answers", async () => {
    const dead = new URL(base);
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    expect(await codeOf(getJson(dead, { headers, signal }))).toBe("unreachable");
    server = createServer();
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  });
});
