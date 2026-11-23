import { describe, expect, it } from "vitest";
import { percentile, summarize, violations } from "../../scripts/load/stats";

describe("percentile", () => {
  const xs = Array.from({ length: 100 }, (_, i) => i + 1);
  it("uses the nearest rank", () => {
    expect(percentile(xs, 50)).toBe(50);
    expect(percentile(xs, 95)).toBe(95);
    expect(percentile(xs, 99)).toBe(99);
    expect(percentile(xs, 100)).toBe(100);
  });
  it("handles empty and single samples", () => {
    expect(percentile([], 95)).toBe(0);
    expect(percentile([7], 99)).toBe(7);
  });
});

describe("summarize", () => {
  it("counts failures and takes percentiles of the successful requests only", () => {
    const s = summarize([
      { ms: 10, ok: true },
      { ms: 20, ok: true },
      { ms: 30, ok: true },
      { ms: 5000, ok: false },
    ]);
    expect(s).toMatchObject({ count: 4, errors: 1, errorRate: 0.25, p50: 20, max: 30 });
  });
  it("is empty-safe", () => {
    expect(summarize([])).toMatchObject({ count: 0, errorRate: 0, p95: 0 });
  });
});

describe("violations", () => {
  const limits = { maxErrorRate: 0, maxP95Ms: 100 };
  it("passes a clean fast run", () => {
    expect(violations("x", summarize([{ ms: 50, ok: true }]), limits)).toEqual([]);
  });
  it("flags errors, slowness and silence", () => {
    expect(violations("x", summarize([{ ms: 1, ok: false }]), limits)[0]).toContain("failed");
    expect(violations("x", summarize([{ ms: 500, ok: true }]), limits)[0]).toContain("p95");
    expect(violations("x", summarize([]), limits)[0]).toContain("no requests");
  });
});
