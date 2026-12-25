import { isUuid } from "@/lib/agency/queries";
import { loaded } from "@/lib/supabase/loaded";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { StoredStatus, SubscriptionView } from "./state";

export type PlanOffer = {
  key: string;
  nameEn: string;
  nameAr: string;
  runs: number;
  clients: number;
  seats: number;
  usd: number | null;
  egp: number | null;
};

// Plans a customer can see: active, not the trial, and priced in at least one currency.
export async function listPlanOffers(): Promise<PlanOffer[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = loaded(await supabase
    .from("plans")
    .select("key, name_en, name_ar, runs_per_month, active_clients, seats, price_usd, price_egp")
    .eq("active", true)
    .neq("key", "trial")
    .order("sort_order"));
  return (data ?? [])
    .filter((p) => p.price_usd != null || p.price_egp != null)
    .map((p) => ({
      key: p.key,
      nameEn: p.name_en,
      nameAr: p.name_ar,
      runs: p.runs_per_month,
      clients: p.active_clients,
      seats: p.seats,
      usd: p.price_usd == null ? null : Number(p.price_usd),
      egp: p.price_egp == null ? null : Number(p.price_egp),
    }));
}

export type AgencySubscription = SubscriptionView & { planKey: string; provider: string };

// Visible to owners and admins of the agency (the database refuses anyone else).
export async function getSubscription(agencyId: string): Promise<AgencySubscription | null> {
  if (!isUuid(agencyId)) return null;
  const supabase = await createSupabaseServerClient();
  const { data } = loaded(await supabase
    .from("subscriptions")
    .select("plan_key, provider, status, current_period_end, cancel_at_period_end, grace_ends_at")
    .eq("agency_id", agencyId)
    .neq("status", "canceled")
    .maybeSingle());
  if (!data) return null;
  return {
    planKey: data.plan_key,
    provider: data.provider,
    status: data.status as StoredStatus,
    currentPeriodEnd: data.current_period_end,
    cancelAtPeriodEnd: data.cancel_at_period_end,
    graceEndsAt: data.grace_ends_at,
  };
}
