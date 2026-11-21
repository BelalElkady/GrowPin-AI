import { describe, expect, it } from "vitest";
import { cooldownRemaining, READ_COOLDOWN_MS } from "@/lib/website/cooldown";

const at = "2026-11-22T10:00:00.000Z";
const t0 = new Date(at).getTime();

describe("cooldownRemaining", () => {
  it("allows the first read", () => expect(cooldownRemaining(null, t0)).toBe(0));
  it("waits out the rest of 30 s", () => {
    expect(cooldownRemaining(at, t0 + 10_000)).toBe(20_000);
    expect(cooldownRemaining(at, t0)).toBe(READ_COOLDOWN_MS);
  });
  it("allows a read exactly at and after the window", () => {
    expect(cooldownRemaining(at, t0 + 30_000)).toBe(0);
    expect(cooldownRemaining(at, t0 + 90_000)).toBe(0);
  });
  it("caps the wait when the stored time is in the future", () =>
    expect(cooldownRemaining(at, t0 - 5_000)).toBe(READ_COOLDOWN_MS));
  it("ignores an unreadable timestamp", () =>
    expect(cooldownRemaining("nope", t0)).toBe(0));
  it("takes a custom window", () =>
    expect(cooldownRemaining(at, t0 + 1_000, 3_000)).toBe(2_000));
});
