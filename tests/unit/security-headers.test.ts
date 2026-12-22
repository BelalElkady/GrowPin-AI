import { describe, expect, it } from "vitest";
import { workerHealth } from "@/lib/admin/worker-health";
import { contentSecurityPolicy, securityHeaders } from "@/lib/security/headers";

describe("contentSecurityPolicy", () => {
  const csp = contentSecurityPolicy("https://abc.supabase.co", false);
  const dir = (name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";

  it("allows the site itself and the Supabase project, and nothing else", () => {
    expect(dir("default-src")).toBe("default-src 'self'");
    expect(dir("connect-src")).toBe("connect-src 'self' https://abc.supabase.co wss://abc.supabase.co");
    expect(dir("img-src")).toContain("https://abc.supabase.co");
    expect(csp).not.toMatch(/https?:\/\/(?!abc\.supabase\.co)[a-z]/);
  });

  it("lets video play from the site, a chosen file and file storage", () => {
    expect(dir("media-src")).toBe("media-src 'self' blob: https://abc.supabase.co");
    expect(contentSecurityPolicy(undefined, false)).toContain("media-src 'self' blob:;");
  });

  it("refuses framing, plugins, other base addresses and other form targets", () => {
    expect(dir("frame-ancestors")).toBe("frame-ancestors 'none'");
    expect(dir("object-src")).toBe("object-src 'none'");
    expect(dir("base-uri")).toBe("base-uri 'self'");
    expect(dir("form-action")).toBe("form-action 'self'");
  });

  it("allows eval only in development", () => {
    expect(dir("script-src")).not.toContain("unsafe-eval");
    expect(dir("script-src")).toContain("'unsafe-inline'");
    expect(contentSecurityPolicy("https://abc.supabase.co", true)).toContain("'unsafe-eval'");
  });

  it("uses ws for a local http Supabase and survives a missing address", () => {
    expect(contentSecurityPolicy("http://127.0.0.1:55321", false)).toContain("ws://127.0.0.1:55321");
    expect(contentSecurityPolicy(undefined, false)).toContain("connect-src 'self'");
    expect(contentSecurityPolicy("not a url", false)).not.toContain("undefined");
  });
});

describe("securityHeaders", () => {
  it("sends the standard protective headers", () => {
    const h = Object.fromEntries(securityHeaders("https://abc.supabase.co", false).map((x) => [x.key, x.value]));
    expect(h["X-Content-Type-Options"]).toBe("nosniff");
    expect(h["X-Frame-Options"]).toBe("DENY");
    expect(h["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(h["Permissions-Policy"]).toContain("camera=()");
    expect(h["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
  });
});

describe("workerHealth", () => {
  it("reads the heartbeat age", () => {
    expect(workerHealth(null)).toBe("unknown");
    expect(workerHealth(10)).toBe("ok");
    expect(workerHealth(90)).toBe("ok");
    expect(workerHealth(91)).toBe("slow");
    expect(workerHealth(600)).toBe("slow");
    expect(workerHealth(601)).toBe("down");
  });
});
