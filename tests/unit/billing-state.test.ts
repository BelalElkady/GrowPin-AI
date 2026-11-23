import { describe, expect, it } from "vitest";
import { accessEndsAt, effectiveStatus, priceFor, type SubscriptionView } from "@/lib/billing/state";

const sub = (o: Partial<SubscriptionView> = {}): SubscriptionView => ({
  status: "active",
  currentPeriodEnd: "2026-12-10T00:00:00Z",
  cancelAtPeriodEnd: false,
  graceEndsAt: null,
  ...o,
});
const at = (s: string) => new Date(s);

describe("effectiveStatus", () => {
  it("is active through the period and 3 days of slack, then ended", () => {
    expect(effectiveStatus(sub(), at("2026-12-01T00:00:00Z"))).toBe("active");
    expect(effectiveStatus(sub(), at("2026-12-12T23:00:00Z"))).toBe("active");
    expect(effectiveStatus(sub(), at("2026-12-13T00:00:00Z"))).toBe("ended");
  });

  it("is canceling when it will not renew, until the paid period ends", () => {
    expect(effectiveStatus(sub({ cancelAtPeriodEnd: true }), at("2026-12-01T00:00:00Z"))).toBe("canceling");
    expect(effectiveStatus(sub({ status: "canceled" }), at("2026-12-09T00:00:00Z"))).toBe("canceling");
    expect(effectiveStatus(sub({ status: "canceled" }), at("2026-12-10T00:00:00Z"))).toBe("ended");
  });

  it("keeps access while payment is past due, until the grace period ends", () => {
    const s = sub({ status: "past_due", graceEndsAt: "2026-12-15T00:00:00Z" });
    expect(effectiveStatus(s, at("2026-12-14T00:00:00Z"))).toBe("past_due");
    expect(effectiveStatus(s, at("2026-12-15T00:00:00Z"))).toBe("ended");
  });

  it("uses a 7 day grace from the period end when none is given", () => {
    const s = sub({ status: "past_due" });
    expect(accessEndsAt(s).toISOString()).toBe("2026-12-17T00:00:00.000Z");
  });

  it("a trialing subscription behaves like an active one", () => {
    expect(effectiveStatus(sub({ status: "trialing" }), at("2026-12-01T00:00:00Z"))).toBe("trialing");
  });
});

describe("priceFor", () => {
  it("shows the pound first in Arabic and the dollar first otherwise, falling back to the other", () => {
    expect(priceFor("ar", { usd: 49, egp: 2400 })).toEqual({ amount: 2400, currency: "EGP" });
    expect(priceFor("en", { usd: 49, egp: 2400 })).toEqual({ amount: 49, currency: "USD" });
    expect(priceFor("ar", { usd: 49, egp: null })).toEqual({ amount: 49, currency: "USD" });
    expect(priceFor("en", { usd: null, egp: null })).toBeNull();
  });
});
