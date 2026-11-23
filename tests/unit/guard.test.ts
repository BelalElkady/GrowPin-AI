import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GuardError,
  allowHosts,
  assertPublicAddress,
  checkedUrl,
  makeGuardedLookup,
} from "@/lib/website/guard";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("assertPublicAddress", () => {
  const blocked = [
    "127.0.0.1",
    "10.0.0.5",
    "172.16.0.1",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "100.127.255.255",
    "0.0.0.0",
    "255.255.255.255",
    "224.0.0.1",
    "192.0.2.1",
    "198.18.0.1",
    "::",
    "::1",
    "fe80::1",
    "fc00::1",
    "fd12:3456::1",
    "::ffff:127.0.0.1",
    "::ffff:7f00:1",
    "::ffff:10.0.0.1",
    "::127.0.0.1",
    "::7f00:1",
    "64:ff9b::7f00:1",
    "64:ff9b:1::1",
    "2002:7f00:1::",
    "2001:db8::1",
    "ff02::1",
    "not-an-ip",
    "",
  ];
  for (const ip of blocked) {
    it(`refuses ${JSON.stringify(ip)}`, () => {
      expect(() => assertPublicAddress(ip)).toThrow(GuardError);
    });
  }
  it("accepts public addresses", () => {
    expect(() => assertPublicAddress("93.184.216.34")).not.toThrow();
    expect(() => assertPublicAddress("2606:4700::1111")).not.toThrow();
    expect(() => assertPublicAddress("::ffff:93.184.216.34")).not.toThrow();
  });
  it("does not leak the address in the error", () => {
    try {
      assertPublicAddress("10.1.2.3");
      expect.unreachable();
    } catch (e) {
      expect((e as Error).message).toBe("blocked");
      expect(String(e)).not.toContain("10.1.2.3");
    }
  });
});

describe("checkedUrl", () => {
  it("refuses bad schemes, credentials and ports", () => {
    expect(() => checkedUrl("file:///etc/passwd")).toThrow(GuardError);
    expect(() => checkedUrl("ftp://example.com/")).toThrow(GuardError);
    expect(() => checkedUrl("javascript:alert(1)")).toThrow(GuardError);
    expect(() => checkedUrl("http://user:pw@example.com")).toThrow(GuardError);
    expect(() => checkedUrl("http://user@example.com")).toThrow(GuardError);
    expect(() => checkedUrl("http://example.com:8080/")).toThrow(GuardError);
    expect(() => checkedUrl("https://example.com:22/")).toThrow(GuardError);
    expect(() => checkedUrl("not a url")).toThrow(GuardError);
  });
  it("accepts default and explicit 80/443 ports, case and trailing dots", () => {
    expect(checkedUrl("http://example.com:80/").hostname).toBe("example.com");
    expect(checkedUrl("https://example.com:443/").hostname).toBe("example.com");
    expect(checkedUrl("https://EXAMPLE.com./a").hostname).toBe("example.com.");
    expect(checkedUrl("https://xn--bcher-kva.example/").hostname).toBe("xn--bcher-kva.example");
  });
  it("resolves relative links against the base", () => {
    expect(checkedUrl("/about", new URL("https://example.com/")).href).toBe("https://example.com/about");
  });
  it("sees the normalised host of IP literals and refuses them", () => {
    for (const raw of [
      "http://127.0.0.1/",
      "http://2130706433/",
      "http://0x7f.0.0.1/",
      "http://017700000001/",
      "http://127.1/",
      "http://0/",
      "http://0.0.0.0/",
      "http://[::1]/",
      "http://[::ffff:127.0.0.1]/",
      "http://[::ffff:7f00:1]/",
      "http://[::]/",
      "http://[fe80::1]/",
      "http://[fc00::1]/",
      "http://169.254.169.254/latest/meta-data",
      "http://100.64.0.1/",
      "http://10.0.0.1:80/",
      "http://example.com@127.0.0.1/",
      "http://127.0.0.1#@example.com/",
      "https://[::1]:443/",
    ]) {
      expect(() => checkedUrl(raw), raw).toThrow(GuardError);
    }
  });
  it("rejects IPv6 zone ids (not parseable as a URL host)", () => {
    expect(() => checkedUrl("http://[fe80::1%25eth0]/")).toThrow(GuardError);
    expect(() => checkedUrl("http://[fe80::1%eth0]/")).toThrow(GuardError);
  });
  it("accepts a public IP literal", () => {
    expect(checkedUrl("http://93.184.216.34/").hostname).toBe("93.184.216.34");
  });
});

describe("allowHosts", () => {
  it("is empty without the variable", () => {
    vi.stubEnv("WEBSITE_FETCH_ALLOW_HOSTS", "");
    expect(allowHosts().size).toBe(0);
  });
  it("is honoured when VERCEL is unset", () => {
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("WEBSITE_FETCH_ALLOW_HOSTS", "127.0.0.1:4010, Localhost:4011");
    expect([...allowHosts()].sort()).toEqual(["127.0.0.1:4010", "localhost:4011"]);
    expect(checkedUrl("http://127.0.0.1:4010/x").port).toBe("4010");
  });
  it("is ignored when VERCEL is set", () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("WEBSITE_FETCH_ALLOW_HOSTS", "127.0.0.1:4010");
    expect(allowHosts().size).toBe(0);
    expect(() => checkedUrl("http://127.0.0.1:4010/")).toThrow(GuardError);
  });
  it("is ignored when GROWPIN_PRODUCTION is set", () => {
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("GROWPIN_PRODUCTION", "1");
    vi.stubEnv("WEBSITE_FETCH_ALLOW_HOSTS", "127.0.0.1:4010");
    expect(allowHosts().size).toBe(0);
    expect(() => checkedUrl("http://127.0.0.1:4010/")).toThrow(GuardError);
    vi.stubEnv("GROWPIN_PRODUCTION", "");
  });
  it("skips only the address and port rules", () => {
    vi.stubEnv("VERCEL", "");
    vi.stubEnv("WEBSITE_FETCH_ALLOW_HOSTS", "127.0.0.1:4010");
    expect(() => checkedUrl("http://127.0.0.1:4011/")).toThrow(GuardError); // other port
    expect(() => checkedUrl("http://127.0.0.2:4010/")).toThrow(GuardError); // other host
    expect(() => checkedUrl("ftp://127.0.0.1:4010/")).toThrow(GuardError); // scheme
    expect(() => checkedUrl("http://u:p@127.0.0.1:4010/")).toThrow(GuardError); // credentials
  });
});

describe("guardedLookup", () => {
  function lookupWith(addresses: { address: string; family: number }[]) {
    return makeGuardedLookup((_h, _o, cb) => cb(null, addresses));
  }
  const run = (
    fn: ReturnType<typeof makeGuardedLookup>,
    all: boolean,
  ): Promise<{ err: Error | null; address: unknown; family?: number }> =>
    new Promise((resolve) =>
      fn("example.com", { all }, (err, address, family) => resolve({ err, address, family })),
    );

  it("refuses when any address is non-public (public first, private second)", async () => {
    const r = await run(
      lookupWith([
        { address: "93.184.216.34", family: 4 },
        { address: "127.0.0.1", family: 4 },
      ]),
      true,
    );
    expect(r.err).toBeInstanceOf(GuardError);
  });
  it("refuses a mapped IPv6 loopback and a metadata address", async () => {
    expect((await run(lookupWith([{ address: "::ffff:127.0.0.1", family: 6 }]), true)).err).toBeInstanceOf(GuardError);
    expect((await run(lookupWith([{ address: "169.254.169.254", family: 4 }]), false)).err).toBeInstanceOf(GuardError);
  });
  it("refuses a hostname that resolves publicly and then privately on the next lookup", async () => {
    let n = 0;
    const fn = makeGuardedLookup((_h, _o, cb) => {
      n += 1;
      cb(null, [{ address: n === 1 ? "93.184.216.34" : "10.0.0.5", family: 4 }]);
    });
    expect((await run(fn, true)).err).toBeNull();
    expect((await run(fn, true)).err).toBeInstanceOf(GuardError);
  });
  it("returns all addresses or the first, in the shape the caller asked for", async () => {
    const addrs = [
      { address: "93.184.216.34", family: 4 },
      { address: "2606:4700::1111", family: 6 },
    ];
    expect((await run(lookupWith(addrs), true)).address).toEqual(addrs);
    const single = await run(lookupWith(addrs), false);
    expect(single.address).toBe("93.184.216.34");
    expect(single.family).toBe(4);
  });
  it("refuses a large answer if one entry is private", async () => {
    const many = Array.from({ length: 200 }, (_, i) => ({ address: `93.184.${i}.1`, family: 4 }));
    many.push({ address: "192.168.0.1", family: 4 });
    expect((await run(lookupWith(many), true)).err).toBeInstanceOf(GuardError);
  });
  it("passes resolver errors through and rejects an empty answer", async () => {
    const failing = makeGuardedLookup((_h, _o, cb) => cb(new Error("ENOTFOUND"), []));
    expect((await run(failing, true)).err?.message).toBe("ENOTFOUND");
    expect((await run(lookupWith([]), true)).err).not.toBeNull();
  });
});
