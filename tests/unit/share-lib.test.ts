import { describe, expect, it } from "vitest";
import { clientOrigin } from "@/lib/reports/model";
import { linkStatus, shareUrl, TOKEN_PATTERN } from "@/lib/share/status";
import { createShareSchema, endOfDayUtc } from "@/lib/share/validate";
import en from "../../messages/en.json";
import ar from "../../messages/ar.json";

describe("linkStatus", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  it("is revoked first, then expired, otherwise active", () => {
    expect(linkStatus({ revokedAt: "2026-11-30T00:00:00Z", expiresAt: null }, now)).toBe("revoked");
    expect(linkStatus({ revokedAt: "2026-11-30T00:00:00Z", expiresAt: "2026-11-01T00:00:00Z" }, now)).toBe("revoked");
    expect(linkStatus({ revokedAt: null, expiresAt: "2026-12-01T12:00:00Z" }, now)).toBe("expired");
    expect(linkStatus({ revokedAt: null, expiresAt: "2026-12-02T00:00:00Z" }, now)).toBe("active");
    expect(linkStatus({ revokedAt: null, expiresAt: null }, now)).toBe("active");
  });
});

describe("shareUrl and token", () => {
  const token = "a".repeat(64);
  it("puts the report's language and token in the path", () => {
    expect(shareUrl("https://ai.growpin.co/", "ar", token)).toBe(`https://ai.growpin.co/ar/r/${token}`);
    expect(shareUrl("https://x.test", "fr", token)).toBe(`https://x.test/en/r/${token}`);
  });
  it("accepts only 64 lower-case hex characters", () => {
    expect(TOKEN_PATTERN.test(token)).toBe(true);
    expect(TOKEN_PATTERN.test("A".repeat(64))).toBe(false);
    expect(TOKEN_PATTERN.test("a".repeat(63))).toBe(false);
    expect(TOKEN_PATTERN.test(`../${"a".repeat(61)}`)).toBe(false);
  });
});

describe("what a client reads", () => {
  it("never shows an edited mark: edited, assumption and benchmark are all estimates", () => {
    expect(clientOrigin("edited")).toBe("estimate");
    expect(clientOrigin("assumption")).toBe("estimate");
    expect(clientOrigin("benchmark")).toBe("estimate");
    expect(clientOrigin("target")).toBe("target");
    expect(clientOrigin("unknown")).toBe("unknown");
    expect(clientOrigin("client_data")).toBe("client_data");
  });

  it("has the same client wording keys in both languages", () => {
    for (const m of [en, ar]) {
      expect(Object.keys(m.reports.clientOrigin).sort()).toEqual(["client_data", "estimate", "target", "unknown"]);
    }
  });
});

describe("createShareSchema", () => {
  const ok = { version: 1, appendices: false, expiresOn: null, override: false };
  it("accepts a valid request and rejects bad versions and dates", () => {
    expect(createShareSchema.safeParse(ok).success).toBe(true);
    expect(createShareSchema.safeParse({ ...ok, expiresOn: "2026-12-31" }).success).toBe(true);
    expect(createShareSchema.safeParse({ ...ok, version: 0 }).success).toBe(false);
    expect(createShareSchema.safeParse({ ...ok, expiresOn: "tomorrow" }).success).toBe(false);
  });
  it("ends an expiry day at the last second, and refuses impossible days", () => {
    expect(endOfDayUtc("2026-12-31")).toBe("2026-12-31T23:59:59.000Z");
    expect(endOfDayUtc("2026-02-30")).toBeNull();
  });
});
