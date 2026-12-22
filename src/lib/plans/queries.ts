import { isUuid } from "@/lib/agency/queries";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type Entitlements = {
  planKey: string;
  planNameEn: string;
  planNameAr: string;
  source: "grant" | "trial" | "none";
  runsLimit: number;
  clientsLimit: number;
  seatsLimit: number;
  concurrentLimit: number;
  periodStart: string;
  periodEnd: string;
  trialEndsAt: string;
  runsUsed: number;
  clientsUsed: number;
  seatsUsed: number;
};

// What the agency's files take and what its plan allows, in bytes, for its members. Null when it could
// not be read.
export async function getStorage(agencyId: string): Promise<{ used: number; limit: number } | null> {
  if (!isUuid(agencyId)) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("agency_storage", { _agency: agencyId });
  const s = data?.[0];
  return error || !s ? null : { used: s.used_bytes, limit: s.limit_bytes };
}

// The plan and usage of an agency, for its members (the database refuses anyone else).
export async function getEntitlements(agencyId: string): Promise<Entitlements | null> {
  if (!isUuid(agencyId)) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("agency_entitlements", { _agency: agencyId });
  const e = data?.[0];
  if (error || !e) return null;
  const { data: plan } = await supabase.from("plans").select("name_en, name_ar").eq("key", e.plan_key).maybeSingle();
  return {
    planKey: e.plan_key,
    planNameEn: plan?.name_en ?? e.plan_key,
    planNameAr: plan?.name_ar ?? e.plan_key,
    source: e.source === "grant" || e.source === "trial" ? e.source : "none",
    runsLimit: e.runs_limit,
    clientsLimit: e.clients_limit,
    seatsLimit: e.seats_limit,
    concurrentLimit: e.concurrent_limit,
    periodStart: e.period_start,
    periodEnd: e.period_end,
    trialEndsAt: e.trial_ends_at,
    runsUsed: e.runs_used,
    clientsUsed: e.clients_used,
    seatsUsed: e.seats_used,
  };
}
