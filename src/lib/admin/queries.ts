import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Tables } from "@/lib/supabase/database.types";

export type AgentRow = Tables<"agents">;
export type PromptVersionRow = Tables<"prompt_versions">;

export async function isPlatformAdmin(): Promise<boolean> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("is_platform_admin");
  return !error && data === true;
}

export async function listAgents(): Promise<AgentRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("agents").select("*").order("sort_order");
  return data ?? [];
}

export async function getAgentDetail(
  key: string,
): Promise<{ agent: AgentRow; versions: PromptVersionRow[] } | null> {
  if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) return null;
  const supabase = await createSupabaseServerClient();
  const [agent, versions] = await Promise.all([
    supabase.from("agents").select("*").eq("key", key).maybeSingle(),
    supabase
      .from("prompt_versions")
      .select("*")
      .eq("agent_key", key)
      .order("version", { ascending: false }),
  ]);
  if (!agent.data) return null;
  return { agent: agent.data, versions: versions.data ?? [] };
}

export type PlanRow = Tables<"plans">;
export type AgencyAdminRow = {
  agencyId: string;
  name: string;
  createdAt: string;
  planKey: string;
  source: string;
  runsUsed: number;
  runsLimit: number;
  clientsUsed: number;
  seatsUsed: number;
  grantId: string | null;
};

export async function listPlans(): Promise<PlanRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("plans").select("*").order("sort_order");
  return data ?? [];
}

// Metadata only: names, plan and usage counts. The database refuses anyone who is not a platform admin.
export async function listAgenciesAdmin(): Promise<AgencyAdminRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("admin_list_agencies");
  return (data ?? []).map((r) => ({
    agencyId: r.agency_id,
    name: r.name,
    createdAt: r.created_at,
    planKey: r.plan_key,
    source: r.source,
    runsUsed: r.runs_used,
    runsLimit: r.runs_limit,
    clientsUsed: r.clients_used,
    seatsUsed: r.seats_used,
    grantId: r.grant_id,
  }));
}

export type RunStats = {
  days: number;
  runs_total: number;
  runs_by_status: Record<string, number>;
  qa_verdicts: Record<string, number>;
  failed_rate: number;
  cost_total: number;
  avg_cost_per_run: number;
  cost_by_model: { model: string; cost: number; calls: number }[];
  cost_by_agency: { agency: string; cost: number; runs: number }[];
};

export async function getRunStats(days: 7 | 30 | 90): Promise<RunStats | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_run_stats", { _days: days });
  return error || !data ? null : (data as unknown as RunStats);
}

export type MarginReport = {
  days: number;
  cost: number;
  revenue: number;
  margin: number;
  rows: { agency: string; plan: string; runs: number; cost: number; revenue: number; margin: number }[];
};

// Estimated from list prices until real payments are recorded; metadata only.
export async function getMarginReport(days: 7 | 30 | 90): Promise<MarginReport | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_margin_report", { _days: days });
  return error || !data ? null : (data as unknown as MarginReport);
}

export type WorkerStatus = {
  last_seen: string | null;
  seconds_since_seen: number | null;
  started_at: string | null;
  queued_runs: number;
  running_runs: number;
  oldest_queued_seconds: number | null;
  pending_digests: number;
  waiting_pdfs: number;
};

export async function getWorkerStatus(): Promise<WorkerStatus | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("admin_worker_status");
  return error || !data ? null : (data as unknown as WorkerStatus);
}
