import dns from "node:dns";
import ipaddr from "ipaddr.js";
import { Agent } from "undici";
import { isProductionHost } from "@/lib/env";

// SSRF guard for the website reader. The server fetches user-entered URLs, so it must never reach
// internal services. Two layers: checkedUrl() vets every URL (scheme, credentials, port, IP
// literals) and guardedLookup() vets every address the socket is actually about to connect to,
// which closes DNS rebinding (there is no separate resolve-then-fetch step).

const MAX_URL_CHARS = 2048;

export class GuardError extends Error {
  readonly code = "blocked" as const;
  // The message is deliberately generic: it must never carry an address or hostname back to a user.
  constructor() {
    super("blocked");
    this.name = "GuardError";
  }
}

// Server-only test allowance for the e2e server on 127.0.0.1. Never honoured on a production host, and read
// from a non-NEXT_PUBLIC variable so it can never reach the browser. An allowed host skips only the
// address and port rules; every other rule still applies.
export function allowHosts(): Set<string> {
  if (isProductionHost()) return new Set();
  const raw = process.env.WEBSITE_FETCH_ALLOW_HOSTS;
  if (!raw) return new Set();
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

function effectivePort(url: URL): string {
  return url.port || (url.protocol === "https:" ? "443" : "80");
}

export function isAllowedHost(url: URL): boolean {
  const allowed = allowHosts();
  if (allowed.size === 0) return false;
  return allowed.has(`${url.hostname.toLowerCase()}:${effectivePort(url)}`);
}

// Ranges that ipaddr.js reports as "unicast" but that must still be refused: the deprecated
// IPv4-compatible ::/96 (::7f00:1 is 127.0.0.1 on some stacks) and the local-use NAT64 prefix.
const EXTRA_BLOCKED_V6 = [
  ipaddr.IPv6.parseCIDR("::/96"),
  ipaddr.IPv6.parseCIDR("64:ff9b:1::/48"),
];

export function assertPublicAddress(ip: string): void {
  let addr: ipaddr.IPv4 | ipaddr.IPv6;
  try {
    addr = ipaddr.process(ip);
  } catch {
    throw new GuardError();
  }
  if (addr.range() !== "unicast") throw new GuardError();
  if (addr.kind() === "ipv6") {
    const v6 = addr as ipaddr.IPv6;
    if (EXTRA_BLOCKED_V6.some((cidr) => v6.match(cidr))) throw new GuardError();
  }
}

function bareHost(url: URL): string {
  const h = url.hostname;
  return h.startsWith("[") && h.endsWith("]") ? h.slice(1, -1) : h;
}

export function checkedUrl(raw: string, base?: URL): URL {
  // The database bounds a stored url at 2048 characters, so longer ones are refused up front.
  if (raw.length > MAX_URL_CHARS) throw new GuardError();
  let url: URL;
  try {
    url = new URL(raw, base);
  } catch {
    throw new GuardError();
  }
  if (url.href.length > MAX_URL_CHARS) throw new GuardError();
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new GuardError();
  if (url.username || url.password) throw new GuardError();
  if (!url.hostname) throw new GuardError();
  if (isAllowedHost(url)) return url;
  if (url.port !== "" && url.port !== "80" && url.port !== "443") throw new GuardError();
  // An IP literal never reaches the DNS lookup, so it is checked here. WHATWG URL has already
  // normalised decimal, hex, octal and short forms (2130706433, 0x7f.1, 127.1) to dotted quads;
  // ipaddr.isValid also accepts those old forms, so anything it recognises is checked as an IP.
  const host = bareHost(url);
  if (ipaddr.isValid(host) || host.includes(":")) assertPublicAddress(host);
  return url;
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | dns.LookupAddress[],
  family?: number,
) => void;

type Resolver = (
  hostname: string,
  options: dns.LookupAllOptions,
  cb: (err: NodeJS.ErrnoException | null, addresses: dns.LookupAddress[]) => void,
) => void;

// Resolves every address of the host and refuses the whole lookup if any one is non-public, so a
// mixed answer (public first, private second) cannot be used to slip through.
export function makeGuardedLookup(resolve: Resolver = dns.lookup as Resolver) {
  return (hostname: string, options: dns.LookupOptions | undefined, callback: LookupCallback) => {
    const opts: dns.LookupAllOptions = {
      all: true,
      ...(options?.family ? { family: options.family } : {}),
      ...(options?.hints ? { hints: options.hints } : {}),
    };
    resolve(hostname, opts, (err, addresses) => {
      if (err) return callback(err, []);
      if (!addresses || addresses.length === 0) {
        return callback(Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" }), []);
      }
      try {
        for (const a of addresses) assertPublicAddress(a.address);
      } catch (e) {
        return callback(e as NodeJS.ErrnoException, []);
      }
      if (options?.all) return callback(null, addresses);
      callback(null, addresses[0].address, addresses[0].family);
    });
  };
}

export const guardedLookup = makeGuardedLookup();

export const fetchAgent = new Agent({ connect: { lookup: guardedLookup as never } });
// Only for hosts on the test allow-list (see allowHosts); never used for user-entered hosts.
export const allowedAgent = new Agent();
