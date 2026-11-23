// What an agency sees of its subscription. The database keeps the stored status; the real state
// also depends on the clock (a past-due subscription ends when its grace period does, a cancelled
// one when the paid period does), so it is worked out here at read time.

export type StoredStatus = "trialing" | "active" | "past_due" | "canceled";
export type SubscriptionView = {
  status: StoredStatus;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  graceEndsAt: string | null;
};

export type EffectiveStatus = "trialing" | "active" | "canceling" | "past_due" | "ended";

// Mirrors worker_apply_subscription: renewals may arrive up to 3 days late, a failed payment
// keeps the plan until the grace period ends (7 days from the period end when none is stated).
export const RENEWAL_SLACK_DAYS = 3;
export const DEFAULT_GRACE_DAYS = 7;
const DAY = 86_400_000;

export function accessEndsAt(s: SubscriptionView): Date {
  const end = new Date(s.currentPeriodEnd).getTime();
  if (s.status === "past_due") return new Date(s.graceEndsAt ? new Date(s.graceEndsAt).getTime() : end + DEFAULT_GRACE_DAYS * DAY);
  if (s.status === "canceled") return new Date(end);
  return new Date(end + RENEWAL_SLACK_DAYS * DAY);
}

export function effectiveStatus(s: SubscriptionView, now: Date = new Date()): EffectiveStatus {
  if (accessEndsAt(s).getTime() <= now.getTime()) return "ended";
  if (s.status === "past_due") return "past_due";
  if (s.status === "canceled" || s.cancelAtPeriodEnd) return "canceling";
  return s.status;
}

export type Money = { usd: number | null; egp: number | null };

// Arabic-speaking customers see the Egyptian pound first, everyone else the dollar.
export function priceFor(locale: string, m: Money): { amount: number; currency: "USD" | "EGP" } | null {
  const order: ("EGP" | "USD")[] = locale === "ar" ? ["EGP", "USD"] : ["USD", "EGP"];
  for (const c of order) {
    const v = c === "USD" ? m.usd : m.egp;
    if (v != null) return { amount: v, currency: c };
  }
  return null;
}
