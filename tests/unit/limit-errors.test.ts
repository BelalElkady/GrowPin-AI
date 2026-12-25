import { describe, expect, it } from "vitest";
import { toErrorCode } from "@/lib/errors";
import { storageState, usageRatio } from "@/lib/plans/usage";
import en from "../../messages/en.json";
import ar from "../../messages/ar.json";

describe("limit errors", () => {
  it.each(["limit_runs", "trial_ended", "limit_clients", "limit_seats", "limit_summaries", "limit_invitations", "report_conflict", "share_blocked", "share_needs_override", "brand_kit_missing", "previous_step_incomplete", "review_required", "already_answered", "link_unavailable", "post_not_ready"])("maps GP:%s to its own code", (code) => {
    expect(toErrorCode({ message: `GP:${code}` })).toBe(code);
  });

  it.each(["limit_runs", "trial_ended", "limit_clients", "limit_seats", "limit_summaries", "limit_invitations", "report_conflict", "share_blocked", "share_needs_override", "brand_kit_missing", "previous_step_incomplete", "review_required", "already_answered", "link_unavailable", "post_not_ready"])("has an English and an Arabic message for %s", (code) => {
    const e = en.errors as Record<string, string>;
    const a = ar.errors as Record<string, string>;
    expect(e[code]?.length).toBeGreaterThan(20);
    expect(a[code]?.length).toBeGreaterThan(10);
  });
});

describe("usageRatio", () => {
  it("is used over limit, capped to 0..1", () => {
    expect(usageRatio(3, 30)).toBeCloseTo(0.1);
    expect(usageRatio(40, 30)).toBe(1);
    expect(usageRatio(0, 30)).toBe(0);
  });
  it("is full when the limit is zero and empty when nothing is used", () => {
    expect(usageRatio(0, 0)).toBe(0);
    expect(usageRatio(2, 0)).toBe(1);
  });
});

describe("storageState", () => {
  it("is near from 80% and full at the limit or over it", () => {
    expect([0, 799, 800, 999, 1000, 1200].map((used) => storageState(used, 1000))).toEqual(["ok", "ok", "near", "near", "full", "full"]);
  });
});
