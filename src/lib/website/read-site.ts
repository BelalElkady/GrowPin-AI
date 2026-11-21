import { fetch as undiciFetch } from "undici";
import { htmlToText, sameSiteLinks } from "./extract";
import { GuardError, allowedAgent, checkedUrl, fetchAgent, isAllowedHost } from "./guard";

export const MAX_PAGES = 5;
export const TIMEOUT_MS = 8000;
export const MAX_BYTES = 2 * 1024 * 1024;
export const MAX_HOPS = 5;
// Overall wall-clock budget for one read, so five slow pages cannot hold a request open for minutes.
export const TOTAL_BUDGET_MS = 30_000;
// What record_website_snapshot keeps.
export const MAX_TEXT_CHARS = 500_000;
const USER_AGENT = "GrowPin-Reader/1.0 (website knowledge reader)";

export type ReadError = "blocked" | "unreachable" | "not_html" | "too_large" | "timeout" | "no_text";

export type ReadResult =
  | { ok: true; pages: { url: string; fetchedAt: string }[]; text: string }
  | { ok: false; error: ReadError };

class ReadFailure extends Error {
  constructor(readonly reason: ReadError) {
    super(reason);
  }
}

const TIMEOUT_CODES = new Set([
  "UND_ERR_HEADERS_TIMEOUT",
  "UND_ERR_BODY_TIMEOUT",
  "UND_ERR_CONNECT_TIMEOUT",
  "ETIMEDOUT",
]);

// fetch wraps socket-level failures (including a refusal from the guarded lookup) in a TypeError
// whose `cause` carries the real error, so the chain is walked.
function classify(err: unknown, timedOut: boolean): ReadError {
  if (timedOut) return "timeout";
  let cur: unknown = err;
  for (let depth = 0; depth < 6 && cur; depth++) {
    if (cur instanceof ReadFailure) return cur.reason;
    if (cur instanceof GuardError || (cur as { name?: string }).name === "GuardError") return "blocked";
    const e = cur as { name?: string; code?: string; cause?: unknown };
    if (e.name === "AbortError" || e.name === "TimeoutError" || (e.code && TIMEOUT_CODES.has(e.code))) {
      return "timeout";
    }
    cur = e.cause;
  }
  return "unreachable";
}

function decoderFor(contentType: string): TextDecoder {
  const label = /charset\s*=\s*"?([\w.:-]+)"?/i.exec(contentType)?.[1];
  if (label) {
    try {
      return new TextDecoder(label);
    } catch {
      // unknown charset: fall through to UTF-8
    }
  }
  return new TextDecoder("utf-8");
}

// Reads at most MAX_BYTES of the (already decompressed) body, then cancels the stream.
async function readCapped(res: Response, contentType: string): Promise<string> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BYTES) {
    await res.body?.cancel().catch(() => undefined);
    throw new ReadFailure("too_large");
  }
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new ReadFailure("too_large");
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return decoderFor(contentType).decode(all);
}

const REDIRECTS = new Set([301, 302, 303, 307, 308]);

type Deps = { fetch?: typeof fetch; now?: () => Date };

// One page: follows at most MAX_HOPS redirects by hand, validating every Location with checkedUrl
// and resolving it through the guarded agent. When `siteOf` is given, the page must stay on that
// site (later pages); the start page may move off-site as long as the guard accepts the target.
async function fetchPage(
  first: URL,
  fetchFn: typeof fetch,
  deadline: number,
  siteOf?: URL,
): Promise<{ url: URL; html: string }> {
  let url = first;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new ReadFailure("timeout");
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, Math.min(TIMEOUT_MS, remaining));
    try {
      const res = await fetchFn(url.href, {
        method: "GET",
        redirect: "manual",
        credentials: "omit",
        headers: { accept: "text/html", "user-agent": USER_AGENT },
        signal: controller.signal,
        // The test allow-list is the only way to reach a non-public address.
        dispatcher: isAllowedHost(url) ? allowedAgent : fetchAgent,
      } as RequestInit);
      if (REDIRECTS.has(res.status)) {
        await res.body?.cancel().catch(() => undefined);
        const location = res.headers.get("location");
        if (!location || hop === MAX_HOPS) throw new ReadFailure("unreachable");
        url = checkedUrl(location, url);
        if (siteOf && !sameSite(url, siteOf)) throw new ReadFailure("unreachable");
        continue;
      }
      if (res.status < 200 || res.status >= 300) {
        await res.body?.cancel().catch(() => undefined);
        throw new ReadFailure("unreachable");
      }
      const type = res.headers.get("content-type") ?? "";
      if (!/^\s*text\/html\s*(;|$)/i.test(type)) {
        await res.body?.cancel().catch(() => undefined);
        throw new ReadFailure("not_html");
      }
      return { url, html: await readCapped(res, type) };
    } catch (err) {
      throw new ReadFailure(classify(err, timedOut));
    } finally {
      clearTimeout(timer);
    }
  }
  throw new ReadFailure("unreachable");
}

function sameSite(a: URL, b: URL): boolean {
  const strip = (h: string) => (h.startsWith("www.") ? h.slice(4) : h);
  return strip(a.hostname.toLowerCase()) === strip(b.hostname.toLowerCase());
}

function cutText(s: string, max: number): string {
  if (s.length <= max) return s;
  const code = s.charCodeAt(max - 1);
  return s.slice(0, code >= 0xd800 && code <= 0xdbff ? max - 1 : max);
}

export async function readSite(start: string, deps: Deps = {}): Promise<ReadResult> {
  const fetchFn = deps.fetch ?? (undiciFetch as unknown as typeof fetch);
  const now = deps.now ?? (() => new Date());
  const deadline = Date.now() + TOTAL_BUDGET_MS;

  let first: URL;
  try {
    first = checkedUrl(start);
  } catch {
    return { ok: false, error: "blocked" };
  }

  const pages: { url: string; fetchedAt: string }[] = [];
  const sections: string[] = [];
  const visited = new Set<string>([first.href]);

  const record = (url: URL, html: string) => {
    pages.push({ url: url.href, fetchedAt: now().toISOString() });
    let extracted = { title: "", text: "" };
    try {
      extracted = htmlToText(html);
    } catch {
      // unparseable markup counts as a page without text
    }
    if (extracted.text) {
      const heading = [extracted.title, `(${url.href})`].filter(Boolean).join(" ");
      sections.push(`# ${heading}\n${extracted.text}`);
    }
  };

  let home: { url: URL; html: string };
  try {
    home = await fetchPage(first, fetchFn, deadline);
  } catch (err) {
    return { ok: false, error: err instanceof ReadFailure ? err.reason : "unreachable" };
  }
  visited.add(home.url.href);
  record(home.url, home.html);

  let links: URL[] = [];
  try {
    links = sameSiteLinks(home.html, home.url);
  } catch {
    links = [];
  }
  let attempts = 1;
  for (const link of links) {
    if (attempts >= MAX_PAGES) break;
    if (visited.has(link.href)) continue;
    visited.add(link.href);
    attempts += 1;
    try {
      const page = await fetchPage(checkedUrl(link.href), fetchFn, deadline, home.url);
      if (visited.has(page.url.href) && page.url.href !== link.href) continue;
      visited.add(page.url.href);
      record(page.url, page.html);
    } catch {
      // a later page that fails or is refused is skipped
    }
  }

  const text = cutText(sections.join("\n\n"), MAX_TEXT_CHARS);
  if (!text) return { ok: false, error: "no_text" };
  return { ok: true, pages, text };
}
