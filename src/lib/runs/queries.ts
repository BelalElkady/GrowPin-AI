import { isUuid } from "@/lib/agency/queries";
import { loaded, loadedPage } from "@/lib/supabase/loaded";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PAGE_SIZE, type RunFilters } from "./filters";
import { CHECK_PLATFORMS, CHECK_STEP, planCheckKey } from "./checks";
import { isManager, MANAGERS, type Manager } from "./departments";
import { summarizeRun, type LiveSummary } from "./live";
import type { OfficeRun } from "./office";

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

export type DeliverableTypeOption = { key: string; nameEn: string; nameAr: string };
// Who works on it, who joins when on the team, and the profile fields it needs answered to start.
export type DeliverableTypeDetail = DeliverableTypeOption & { coreAgents: string[]; optionalAgents: string[]; managers: string[]; requiredInputs: string[]; active: boolean };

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
  startedAt: string | null;
  finishedAt: string | null;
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
  plan: { objective?: string; steps?: { agent: string; task: string; depends_on: string[]; by?: string }[]; managers?: string[]; handsOn?: string[]; accounts?: string[] | null } | null;
  // 2 when the run has managers, 1 when one Director did it all (older runs and calendars).
  flow: number;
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
  // The project's team when the run started; null is everyone.
  team: string[] | null;
  // Whether the client's shared page shows the account check.
  accountCheckVisible: boolean;
  // Whether the profile held links to social pages when the run started.
  socialLinks: boolean;
};

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

function stepOrder(key: string, plan: RunDetail["plan"]): number {
  if (key === "plan") return 0;
  // The account checks come right after the plan, before any brief.
  const check = [CHECK_STEP, ...CHECK_PLATFORMS.map(planCheckKey)].indexOf(key);
  if (check >= 0) return 0.05 + check / 100;
  // The managers brief before the specialists work, and report after them.
  if (key.startsWith("brief:")) return 0.1 + (isManager(key.slice(6)) ? MANAGERS.indexOf(key.slice(6) as Manager) : 9) / 100;
  if (key.startsWith("combine:")) return 1.995 + (isManager(key.slice(8)) ? MANAGERS.indexOf(key.slice(8) as Manager) : 9) / 10_000;
  if (key.startsWith("spec:")) {
    const i = plan?.steps?.findIndex((s) => `spec:${s.agent}` === key) ?? -1;
    return 1 + (i < 0 ? 99 : i) / 100;
  }
  // A content calendar's writing batches come after the specialists, in number order.
  if (key.startsWith("cal:")) return 1.99 + Number(key.slice(4)) / 10_000;
  return ["consolidate", "qa", "consolidate_r1", "qa_r1"].indexOf(key) + 2;
}

export async function listDeliverableTypes(activeOnly = true): Promise<DeliverableTypeDetail[]> {
  const supabase = await createSupabaseServerClient();
  let q = supabase.from("deliverable_types").select("key, name_en, name_ar, core_agents, optional_agents, managers, required_inputs, active").order("sort_order");
  if (activeOnly) q = q.eq("active", true);
  const { data } = loaded(await q);
  return (data ?? []).map((t) => ({
    key: t.key,
    nameEn: t.name_en,
    nameAr: t.name_ar,
    coreAgents: t.core_agents,
    optionalAgents: t.optional_agents,
    managers: t.managers,
    requiredInputs: t.required_inputs,
    active: t.active,
  }));
}

// The agents a project's team can be chosen from: names only, the registry itself is admin-only.
export async function listActiveSpecialists(): Promise<string[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = loaded(await supabase.rpc("active_specialists"));
  return data ?? [];
}

export async function getRunDetail(runId: string): Promise<RunDetail | null> {
  if (!isUuid(runId)) return null;
  const supabase = await createSupabaseServerClient();
  const { data: r } = loaded(await supabase
    .from("runs")
    .select(
      "id, agency_id, client_id, type_key, language, brief, requested_agents, status, error_code, flow, plan, questions, answers, result, qa_verdict, revision_count, created_at, started_at, finished_at, account_check_visible, team, social_links:context_snapshot->socialLinks",
    )
    .eq("id", runId)
    .maybeSingle());
  if (!r) return null;
  const [steps, type, client] = await Promise.all([
    supabase
      .from("run_steps")
      .select("id, step_key, agent_key, status, attempt, tokens_in, tokens_out, cost_usd, error_code, narrative, data, task, started_at, finished_at")
      .eq("run_id", runId),
    supabase.from("deliverable_types").select("name_en, name_ar").eq("key", r.type_key).maybeSingle(),
    supabase.from("clients").select("name").eq("id", r.client_id).maybeSingle(),
  ]);
  [steps, type, client].forEach(loaded);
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
      startedAt: s.started_at,
      finishedAt: s.finished_at,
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
    flow: r.flow,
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
    team: r.team,
    accountCheckVisible: r.account_check_visible,
    socialLinks: r.social_links === true,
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
  // How far a run that is still going has got; null once it has stopped.
  progress: { done: number; total: number | null } | null;
};

// The agency's runs the signed-in user can see (RLS decides), newest first.
export async function listRuns(agencyId: string, f: RunFilters): Promise<{ rows: RunListRow[]; total: number }> {
  if (!isUuid(agencyId)) return { rows: [], total: 0 };
  const supabase = await createSupabaseServerClient();
  let q = supabase
    .from("runs")
    .select("id, client_id, type_key, language, status, plan, created_at, finished_at, clients(name)", { count: "exact" })
    .eq("agency_id", agencyId);
  if (f.status) q = q.eq("status", f.status);
  if (f.clientId) q = q.eq("client_id", f.clientId);
  if (f.typeKey) q = q.eq("type_key", f.typeKey);
  const from = (f.page - 1) * PAGE_SIZE;
  const { data, count } = loadedPage(await q.order("created_at", { ascending: false }).range(from, from + PAGE_SIZE - 1));
  const runs = data ?? [];
  const costs = new Map<string, number>();
  const stepsOf = new Map<string, { stepKey: string; status: string }[]>();
  if (runs.length) {
    const { data: steps } = loaded(await supabase
      .from("run_steps")
      .select("run_id, cost_usd, step_key, status")
      .in("run_id", runs.map((r) => r.id)));
    for (const s of steps ?? []) {
      costs.set(s.run_id, (costs.get(s.run_id) ?? 0) + Number(s.cost_usd));
      stepsOf.set(s.run_id, [...(stepsOf.get(s.run_id) ?? []), { stepKey: s.step_key, status: s.status }]);
    }
  }
  const progressOf = (r: (typeof runs)[number]) => {
    if (!ACTIVE_RUN_STATUSES.includes(r.status as RunStatus)) return null;
    const { done, total } = summarizeRun((r.plan as RunDetail["plan"]) ?? null, stepsOf.get(r.id) ?? []);
    return { done, total };
  };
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
      progress: progressOf(r),
    })),
  };
}

export const STATUS_CHIPS = ["running", "waiting_for_input", "completed", "failed"] as const;
export type RunCounts = { all: number } & Record<(typeof STATUS_CHIPS)[number], number>;

// How many of the agency's runs (that the user can see) are in each headline state, for the
// summary chips above the Runs list. One count-only query per chip, run side by side.
export async function countRunsByStatus(agencyId: string): Promise<RunCounts> {
  const zero: RunCounts = { all: 0, running: 0, waiting_for_input: 0, completed: 0, failed: 0 };
  if (!isUuid(agencyId)) return zero;
  const supabase = await createSupabaseServerClient();
  const count = async (status?: RunStatus) => {
    let q = supabase.from("runs").select("id", { count: "exact", head: true }).eq("agency_id", agencyId);
    if (status) q = q.eq("status", status);
    const { count: n } = loaded(await q);
    return n ?? 0;
  };
  const [all, ...rest] = await Promise.all([count(), ...STATUS_CHIPS.map((s) => count(s))]);
  return { all, ...Object.fromEntries(STATUS_CHIPS.map((s, i) => [s, rest[i]])) } as RunCounts;
}

export async function listAgencyClients(agencyId: string): Promise<{ id: string; name: string }[]> {
  if (!isUuid(agencyId)) return [];
  const supabase = await createSupabaseServerClient();
  const { data } = loaded(await supabase.from("clients").select("id, name").eq("agency_id", agencyId).order("name"));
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
  const { data, count } = loadedPage(await supabase
    .from("runs")
    .select("id, client_id, type_key, language, status, qa_verdict, finished_at, created_at, clients(name)", { count: "exact" })
    .eq("agency_id", agencyId)
    .in("status", ["completed", "needs_revision"])
    .not("result", "is", null)
    .order("finished_at", { ascending: false, nullsFirst: false })
    .range(from, from + PAGE_SIZE - 1));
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
  const { data } = loaded(await supabase
    .from("runs")
    .select("id, type_key, status, plan, created_at, clients(name)")
    .eq("agency_id", agencyId)
    .in("status", [...ACTIVE_RUN_STATUSES])
    .order("created_at", { ascending: false })
    .limit(limit));
  const runs = data ?? [];
  if (!runs.length) return [];
  const { data: steps } = loaded(await supabase.from("run_steps").select("run_id, step_key, status").in("run_id", runs.map((r) => r.id)));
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

export type OfficeRunView = OfficeRun & { id: string; typeName: { en: string; ar: string } };

// The run a project's team is working on now (the newest one still going), for the office on its page.
export async function getOfficeRun(clientId: string): Promise<OfficeRunView | null> {
  if (!isUuid(clientId)) return null;
  const supabase = await createSupabaseServerClient();
  const { data: r } = loaded(await supabase
    .from("runs")
    .select("id, type_key, status, flow, plan")
    .eq("client_id", clientId)
    .in("status", [...ACTIVE_RUN_STATUSES])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle());
  if (!r) return null;
  const [steps, type] = await Promise.all([
    supabase.from("run_steps").select("step_key, status").eq("run_id", r.id),
    supabase.from("deliverable_types").select("name_en, name_ar").eq("key", r.type_key).maybeSingle(),
  ]);
  [steps, type].forEach(loaded);
  return {
    id: r.id,
    typeName: { en: type.data?.name_en ?? r.type_key, ar: type.data?.name_ar ?? r.type_key },
    status: r.status,
    flow: r.flow,
    plan: (r.plan as RunDetail["plan"]) ?? null,
    steps: (steps.data ?? []).map((s) => ({ stepKey: s.step_key, status: s.status })),
    hasReport: false,
  };
}

// How many runs a client has had (any status), for the client page's setup steps.
export async function countClientRuns(clientId: string): Promise<number> {
  if (!isUuid(clientId)) return 0;
  const supabase = await createSupabaseServerClient();
  const { count } = loaded(await supabase.from("runs").select("id", { count: "exact", head: true }).eq("client_id", clientId));
  return count ?? 0;
}
