import { isUuid } from "@/lib/agency/queries";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PAGE_SIZE, type RunFilters } from "./filters";
import { summarizeRun, type LiveSummary } from "./live";

// Reads go through RLS: a run, its steps and its type are visible to anyone who can access the
// client. No prompt text is stored in these tables (README rule 16).

export type RunStatus =
  | "draft"
  | "queued"
  | "running"
  | "waiting_for_input"
  | "needs_revision"
  | "blocked"
  | "failed"
  | "cancelled"
  | "completed";

export const ACTIVE_RUN_STATUSES: readonly RunStatus[] = ["queued", "running", "waiting_for_input"];

export type RunListItem = { id: string; typeKey: string; status: RunStatus; language: string; createdAt: string };

export type DeliverableTypeOption = { key: string; nameEn: string; nameAr: string };

export type StepView = {
  id: string;
  stepKey: string;
  agentKey: string | null;
  status: string;
  attempt: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  errorCode: string | null;
  narrative: string | null;
  data: unknown;
  task: string | null;
};

export type RunDetail = {
  id: string;
  agencyId: string;
  clientId: string;
  clientName: string;
  typeKey: string;
  typeName: { en: string; ar: string };
  language: string;
  brief: string;
  requested: string[];
  status: RunStatus;
  errorCode: string | null;
  plan: { objective?: string; steps?: { agent: string; task: string; depends_on: string[] }[] } | null;
  questions: string[];
  answers: string[];
  result: { narrative?: string | null; data?: unknown } | null;
  qaVerdict: string | null;
  qaIssues: { severity: string; location: string; problem: string; fix: string }[];
  revisionCount: number;
  costUsd: number;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  steps: StepView[];
};

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

function stepOrder(key: string, plan: RunDetail["plan"]): number {
  if (key === "plan") return 0;
  if (key.startsWith("spec:")) {
    const i = plan?.steps?.findIndex((s) => `spec:${s.agent}` === key) ?? -1;
    return 1 + (i < 0 ? 99 : i) / 100;
  }
  return ["consolidate", "qa", "consolidate_r1", "qa_r1"].indexOf(key) + 2;
}

export async function listClientRuns(clientId: string, limit = 5): Promise<RunListItem[]> {
  if (!isUuid(clientId)) return [];
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("runs")
    .select("id, type_key, status, language, created_at")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data ?? []).map((r) => ({
    id: r.id,
    typeKey: r.type_key,
    status: r.status as RunStatus,
    language: r.language,
    createdAt: r.created_at,
  }));
}

export async function listDeliverableTypes(activeOnly = true): Promise<(DeliverableTypeOption & { coreAgents: string[]; active: boolean })[]> {
  const supabase = await createSupabaseServerClient();
  let q = supabase.from("deliverable_types").select("key, name_en, name_ar, core_agents, active").order("sort_order");
  if (activeOnly) q = q.eq("active", true);
  const { data } = await q;
  return (data ?? []).map((t) => ({ key: t.key, nameEn: t.name_en, nameAr: t.name_ar, coreAgents: t.core_agents, active: t.active }));
}

export async function getRunDetail(runId: string): Promise<RunDetail | null> {
  if (!isUuid(runId)) return null;
  const supabase = await createSupabaseServerClient();
  const { data: r } = await supabase
    .from("runs")
    .select(
      "id, agency_id, client_id, type_key, language, brief, requested_agents, status, error_code, plan, questions, answers, result, qa_verdict, revision_count, created_at, started_at, finished_at",
    )
    .eq("id", runId)
    .maybeSingle();
  if (!r) return null;
  const [steps, type, client] = await Promise.all([
    supabase
      .from("run_steps")
      .select("id, step_key, agent_key, status, attempt, tokens_in, tokens_out, cost_usd, error_code, narrative, data, task")
      .eq("run_id", runId),
    supabase.from("deliverable_types").select("name_en, name_ar").eq("key", r.type_key).maybeSingle(),
    supabase.from("clients").select("name").eq("id", r.client_id).maybeSingle(),
  ]);
  const plan = (r.plan && typeof r.plan === "object" ? r.plan : null) as RunDetail["plan"];
  const views: StepView[] = (steps.data ?? [])
    .map((s) => ({
      id: s.id,
      stepKey: s.step_key,
      agentKey: s.agent_key,
      status: s.status,
      attempt: s.attempt,
      tokensIn: s.tokens_in,
      tokensOut: s.tokens_out,
      costUsd: Number(s.cost_usd),
      errorCode: s.error_code,
      narrative: s.narrative,
      data: s.data,
      task: s.task,
    }))
    .sort((a, b) => stepOrder(a.stepKey, plan) - stepOrder(b.stepKey, plan));
  // The last QA step's issues explain the verdict.
  const lastQa = [...views].reverse().find((s) => s.stepKey.startsWith("qa") && s.status === "completed");
  const issues = (lastQa?.data as { issues?: RunDetail["qaIssues"] } | null)?.issues;
  return {
    id: r.id,
    agencyId: r.agency_id,
    clientId: r.client_id,
    clientName: client.data?.name ?? "",
    typeKey: r.type_key,
    typeName: { en: type.data?.name_en ?? r.type_key, ar: type.data?.name_ar ?? r.type_key },
    language: r.language,
    brief: r.brief,
    requested: r.requested_agents,
    status: r.status as RunStatus,
    errorCode: r.error_code,
    plan,
    questions: strings(r.questions),
    answers: strings(r.answers),
    result: (r.result && typeof r.result === "object" ? r.result : null) as RunDetail["result"],
    qaVerdict: r.qa_verdict,
    qaIssues: Array.isArray(issues) ? issues : [],
    revisionCount: r.revision_count,
    costUsd: views.reduce((sum, s) => sum + s.costUsd, 0),
    createdAt: r.created_at,
    startedAt: r.started_at,
    finishedAt: r.finished_at,
    steps: views,
  };
}

export type RunListRow = {
  id: string;
  clientId: string;
  clientName: string;
  typeKey: string;
  language: string;
  status: RunStatus;
  costUsd: number;
  createdAt: string;
  finishedAt: string | null;
};

// The agency's runs the signed-in user can see (RLS decides), newest first.
export async function listRuns(agencyId: string, f: RunFilters): Promise<{ rows: RunListRow[]; total: number }> {
  if (!isUuid(agencyId)) return { rows: [], total: 0 };
  const supabase = await createSupabaseServerClient();
  let q = supabase
    .from("runs")
    .select("id, client_id, type_key, language, status, created_at, finished_at, clients(name)", { count: "exact" })
    .eq("agency_id", agencyId);
  if (f.status) q = q.eq("status", f.status);
  if (f.clientId) q = q.eq("client_id", f.clientId);
  if (f.typeKey) q = q.eq("type_key", f.typeKey);
  const from = (f.page - 1) * PAGE_SIZE;
  const { data, count } = await q.order("created_at", { ascending: false }).range(from, from + PAGE_SIZE - 1);
  const runs = data ?? [];
  const costs = new Map<string, number>();
  if (runs.length) {
    const { data: steps } = await supabase.from("run_steps").select("run_id, cost_usd").in("run_id", runs.map((r) => r.id));
    for (const s of steps ?? []) costs.set(s.run_id, (costs.get(s.run_id) ?? 0) + Number(s.cost_usd));
  }
  return {
    total: count ?? 0,
    rows: runs.map((r) => ({
      id: r.id,
      clientId: r.client_id,
      clientName: r.clients?.name ?? "",
      typeKey: r.type_key,
      language: r.language,
      status: r.status as RunStatus,
      costUsd: costs.get(r.id) ?? 0,
      createdAt: r.created_at,
      finishedAt: r.finished_at,
    })),
  };
}

export async function listAgencyClients(agencyId: string): Promise<{ id: string; name: string }[]> {
  if (!isUuid(agencyId)) return [];
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("clients").select("id, name").eq("agency_id", agencyId).order("name");
  return data ?? [];
}

export type ReportListRow = {
  id: string;
  clientId: string;
  clientName: string;
  typeKey: string;
  language: string;
  status: RunStatus;
  qaVerdict: string | null;
  finishedAt: string | null;
};

// Runs that produced a report (it exists once a run is completed or needs revision), newest first.
// RLS limits them to the clients the signed-in user can see.
export async function listReports(agencyId: string, page: number): Promise<{ rows: ReportListRow[]; total: number }> {
  if (!isUuid(agencyId)) return { rows: [], total: 0 };
  const supabase = await createSupabaseServerClient();
  const from = (Math.max(1, page) - 1) * PAGE_SIZE;
  const { data, count } = await supabase
    .from("runs")
    .select("id, client_id, type_key, language, status, qa_verdict, finished_at, created_at, clients(name)", { count: "exact" })
    .eq("agency_id", agencyId)
    .in("status", ["completed", "needs_revision"])
    .not("result", "is", null)
    .order("finished_at", { ascending: false, nullsFirst: false })
    .range(from, from + PAGE_SIZE - 1);
  return {
    total: count ?? 0,
    rows: (data ?? []).map((r) => ({
      id: r.id,
      clientId: r.client_id,
      clientName: r.clients?.name ?? "",
      typeKey: r.type_key,
      language: r.language,
      status: r.status as RunStatus,
      qaVerdict: r.qa_verdict,
      finishedAt: r.finished_at ?? r.created_at,
    })),
  };
}

export type LiveRun = { id: string; clientName: string; typeKey: string; status: RunStatus; createdAt: string } & LiveSummary;

// The agency's workflows that are still going (queued, running or waiting for an answer), with how
// far each has got. Reads go through RLS like every other run read.
export async function listActiveRuns(agencyId: string, limit = 5): Promise<LiveRun[]> {
  if (!isUuid(agencyId)) return [];
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("runs")
    .select("id, type_key, status, plan, created_at, clients(name)")
    .eq("agency_id", agencyId)
    .in("status", [...ACTIVE_RUN_STATUSES])
    .order("created_at", { ascending: false })
    .limit(limit);
  const runs = data ?? [];
  if (!runs.length) return [];
  const { data: steps } = await supabase.from("run_steps").select("run_id, step_key, status").in("run_id", runs.map((r) => r.id));
  return runs.map((r) => ({
    id: r.id,
    clientName: r.clients?.name ?? "",
    typeKey: r.type_key,
    status: r.status as RunStatus,
    createdAt: r.created_at,
    ...summarizeRun(
      (r.plan as RunDetail["plan"]) ?? null,
      (steps ?? []).filter((x) => x.run_id === r.id).map((x) => ({ stepKey: x.step_key, status: x.status })),
    ),
  }));
}
