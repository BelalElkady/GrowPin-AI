import { describe, expect, it } from "vitest";
import { digestCanRetry } from "@/lib/knowledge/digest-stale";

const now = new Date("2026-11-23T12:00:00Z").getTime();
const ago = (min: number) => new Date(now - min * 60_000).toISOString();

describe("digestCanRetry", () => {
  it("offers a retry for a failed or missing digest", () => {
    expect(digestCanRetry("failed", ago(1), now)).toBe(true);
    expect(digestCanRetry(null, null, now)).toBe(true);
  });
  it("offers a retry for a digest pending longer than 15 minutes, not a fresh one", () => {
    expect(digestCanRetry("pending", ago(16), now)).toBe(true);
    expect(digestCanRetry("pending", ago(2), now)).toBe(false);
  });
  it("never for a ready digest", () => {
    expect(digestCanRetry("ok", ago(600), now)).toBe(false);
  });
});
