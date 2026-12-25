// Test helper (not a test): an in-memory RunStore that follows the same claim, finish and
// status rules as the worker RPCs in supabase/migrations/20261123000100_runs.sql.
import type { ModelRequest, ModelResult, callModel } from "@/lib/ai/openrouter";
import type { AgentKind } from "@/lib/ai/schemas";
import { RETRYABLE, type StepError } from "@/worker/core/limits";
import type { EmailJob } from "@/worker/core/notify-email";
import type {
  AgentConfig,
  ClientKnowledge,
  DeliverableType,
  DigestRecord,
  DigestSource,
  RunPatch,
  RunRow,
  RunStore,
  StepOutcome,
  StepRow,
} from "@/worker/core/types";

export const SPECIALISTS = [
  "strategy",
  "paid_media",
  "crm_automation",
  "commercial",
  "seo",
  "content_social",
  "b2b_sales",
  "analytics",
  "cro",
  "creative",
  "sales_planner",
];

const KINDS: Record<string, AgentKind> = {
  director_plan: "planner",
  director_consolidate: "consolidator",
  commercial_route: "planner",
  commercial_signoff: "consolidator",
  sales_brief: "planner",
  sales_combine: "consolidator",
  bizdev_brief: "planner",
  bizdev_combine: "consolidator",
  qa_reviewer: "qa",
  digest: "digest",
  calendar_writer: "calendar",
  article_writer: "calendar",
  account_analyst: "analyst",
  website_reader: "website",
  // Switched off, but older runs still use them.
  sales_enablement: "specialist",
  partnerships: "specialist",
  ...Object.fromEntries(SPECIALISTS.map((k) => [k, "specialist" as const])),
};

export const TYPES: DeliverableType[] = [
  { key: "lead_gen_90", nameEn: "90-day lead generation plan", coreAgents: ["strategy", "paid_media", "crm_automation", "commercial"], optionalAgents: [], managers: [], active: true },
  { key: "go_to_market", nameEn: "Go-to-market", coreAgents: ["strategy", "commercial", "sales_planner"], optionalAgents: ["paid_media", "content_social"], managers: [], active: true },
  { key: "paid_ads", nameEn: "Paid ads", coreAgents: ["paid_media", "creative"], optionalAgents: [], managers: [], active: true },
  { key: "content_calendar", nameEn: "Content calendar", coreAgents: ["content_social", "creative"], optionalAgents: [], managers: [], active: true },
  { key: "sales_plan", nameEn: "Sales plan", coreAgents: ["sales_planner", "commercial"], optionalAgents: ["b2b_sales", "crm_automation"], managers: [], active: true },
  { key: "business_development", nameEn: "Business development plan", coreAgents: ["commercial"], optionalAgents: ["b2b_sales", "sales_planner"], managers: ["bizdev"], active: true },
  { key: "sales_enablement", nameEn: "Sales enablement kit", coreAgents: [], optionalAgents: ["b2b_sales", "creative"], managers: ["sales"], active: true },
  { key: "custom", nameEn: "Custom", coreAgents: [], optionalAgents: [], managers: [], active: true },
];

const FINISHED = new Set(["needs_revision", "blocked", "failed", "cancelled", "completed"]);

export const EMPTY_KNOWLEDGE: ClientKnowledge = { facts: [], documents: [], dataFiles: [], website: null, systems: [] };

export function makeRun(over: Partial<RunRow> = {}): RunRow {
  return {
    id: "run-1",
    agency_id: "agency-1",
    client_id: "client-1",
    type_key: "lead_gen_90",
    language: "en",
    brief: "Grow leads",
    options: null,
    requested_agents: [],
    team: null,
    status: "queued",
    context_snapshot: null,
    plan: null,
    questions: null,
    answers: null,
    result: null,
    qa_verdict: null,
    revision_count: 0,
    cost_ceiling_usd: 2,
    error_code: null,
    created_by: null,
    created_at: "2026-11-23T00:00:00Z",
    started_at: null,
    finished_at: null,
    updated_at: "2026-11-23T00:00:00Z",
    lease_until: null,
    not_before: null,
    pauses: 0,
    crashes: 0,
    lease_token: null,
    counts_toward_usage: true,
    account_check_visible: false,
    calendar_version: 1,
    calendar_sent_version: null,
    flow: 1,
    ...over,
  };
}

export type FakeCall = { stepId: string | null; runId: string | null; purpose: "run_step" | "digest"; model: string; costUsd: number };

export type FakeAccount = {
  id: string;
  clientId: string;
  platform: "instagram" | "facebook";
  externalId: string;
  handle: string;
  status: "connected" | "expired";
  token: string;
  /** Upkeep only: the Meta user who connected it, and when its token expires / was last refreshed. */
  metaUserId?: string;
  tokenExpiresAt?: string | null;
  tokenRefreshedAt?: string;
};

export function createFakeStore(seed: {
  runs?: RunRow[];
  knowledge?: ClientKnowledge;
  agents?: Partial<Record<string, Partial<AgentConfig>>>;
  digests?: DigestSource[];
  emails?: EmailJob[];
  accounts?: FakeAccount[];
  /** Pending Meta data-deletion requests. */
  deletions?: { id: string; signedRequest: string }[];
  /** Page choices nobody finished, by id: when each expires (ISO). */
  choices?: { id: string; expiresAt: string }[];
  /** What pastCalendar answers, by channel. */
  past?: Record<string, { date: string; format: string; topic: string }[]>;
} = {}) {
  const runs = new Map<string, RunRow>((seed.runs ?? [makeRun()]).map((r) => [r.id, { ...r }]));
  const steps = new Map<string, StepRow>();
  const calls: FakeCall[] = [];
  // Runs whose calendar the worker sent to the Content board.
  const sent: string[] = [];
  const digests = new Map<string, DigestRecord>();
  const finishes: { stepId: string; outcome: StepOutcome }[] = [];
  let seq = 0;
  // A controllable clock for leases and delays.
  let nowMs = Date.parse("2026-11-23T12:00:00Z");
  const iso = (ms: number) => new Date(ms).toISOString();
  const held = (lease: string | null) => !!lease && Date.parse(lease) > nowMs;
  const queue = new Map<
    string,
    { status: "pending" | "ok" | "failed"; attempts: number; leaseUntil: string | null; token: string | null }
  >((seed.digests ?? []).map((d) => [d.digestId, { status: "pending" as const, attempts: 0, leaseUntil: null, token: null }]));
  const renewals: string[] = [];
  const releases: string[] = [];
  let emailClaims = 0;
  const emailState = new Map<string, { sent: boolean; attempts: number; lastMs: number | null }>(
    (seed.emails ?? []).map((e) => [e.id, { sent: false, attempts: 0, lastMs: null }]),
  );
  let tokens = 0;
  const accounts = new Map<string, FakeAccount>((seed.accounts ?? []).map((a) => [a.id, { ...a }]));
  const expired: string[] = [];
  let metaSecret: string | null = null;
  const deletions = new Map<string, { signedRequest: string; status: "pending" | "done" | "invalid" }>(
    (seed.deletions ?? []).map((d) => [d.id, { signedRequest: d.signedRequest, status: "pending" as const }]),
  );
  const tokenReads: string[] = [];
  const choices = new Map<string, { expiresAt: string }>((seed.choices ?? []).map((c) => [c.id, { expiresAt: c.expiresAt }]));

  const agent = (key: string): AgentConfig | null => {
    const kind = KINDS[key];
    if (!kind) return null;
    return {
      key,
      kind,
      model: "test/model",
      maxTokens: 4000,
      temperature: 0.4,
      active: true,
      body: `PROMPT-${key}`,
      version: 1,
      ...seed.agents?.[key],
    };
  };

  const store: RunStore = {
    async getRun(id) {
      const r = runs.get(id);
      return r ? { ...r } : null;
    },
    async loadKnowledge() {
      return seed.knowledge ?? EMPTY_KNOWLEDGE;
    },
    async getAgent(key) {
      return agent(key);
    },
    async listSpecialists() {
      return SPECIALISTS.filter((k) => agent(k)?.active);
    },
    async getDeliverableType(key) {
      return TYPES.find((t) => t.key === key) ?? null;
    },
    async claimStep(runId, stepKey, agentKey, dependsOn, task) {
      const run = runs.get(runId);
      if (!run) throw new Error("GP:not_found");
      if (run.status !== "queued" && run.status !== "running") return null;
      let s = [...steps.values()].find((x) => x.run_id === runId && x.step_key === stepKey);
      if (!s) {
        s = {
          id: `step-${++seq}`,
          run_id: runId,
          agency_id: run.agency_id,
          client_id: run.client_id,
          step_key: stepKey,
          agent_key: agentKey,
          prompt_version: null,
          model: null,
          status: "queued",
          attempt: 0,
          depends_on: dependsOn,
          task,
          narrative: null,
          data: null,
          error_code: null,
          skip_reason: null,
          tokens_in: 0,
          tokens_out: 0,
          cost_usd: 0,
          started_at: null,
          finished_at: null,
        };
        steps.set(s.id, s);
      }
      const retryable = s.status === "failed" && RETRYABLE.has(s.error_code as StepError);
      let claimed = false;
      if (s.attempt < 3 && (s.status === "queued" || s.status === "incomplete" || retryable)) {
        s.status = "running";
        s.attempt += 1;
        s.error_code = null;
        claimed = true;
      }
      return { step: { ...s }, claimed };
    },
    async finishStep(stepId, o) {
      const s = steps.get(stepId);
      if (!s) throw new Error("GP:not_found");
      finishes.push({ stepId, outcome: o });
      if (s.status !== "running") {
        // Cancelled or reclaimed meanwhile: state unchanged, the call is still billed.
        s.tokens_in += o.tokensIn;
        s.tokens_out += o.tokensOut;
        s.cost_usd += o.costUsd ?? 0;
      } else {
        s.status = o.status;
        if (o.status === "completed") {
          s.narrative = o.narrative;
          s.data = o.data as StepRow["data"];
          s.error_code = null;
        } else {
          s.error_code = o.error;
          if (o.data != null) s.data = o.data as StepRow["data"];
        }
        s.prompt_version = o.version ?? s.prompt_version;
        s.model = o.model ?? s.model;
        s.tokens_in += o.tokensIn;
        s.tokens_out += o.tokensOut;
        s.cost_usd += o.costUsd ?? 0;
      }
      if (o.model) calls.push({ stepId, runId: s.run_id, purpose: "run_step", model: o.model, costUsd: o.costUsd ?? 0 });
    },
    async updateRun(runId, patch: RunPatch) {
      const r = runs.get(runId);
      if (!r) throw new Error("GP:not_found");
      const next = { ...r, ...patch };
      if (patch.status && patch.status !== r.status) {
        if (FINISHED.has(r.status)) throw new Error("GP:invalid_input");
        if (patch.status === "completed") {
          const own = [...steps.values()].filter((s) => s.run_id === runId);
          const unchecked = next.qa_verdict === "not_checked" && (next.options as { review?: boolean } | null)?.review === false;
          if (
            (!unchecked && (next.qa_verdict !== "pass" || !own.some((s) => s.agent_key === "qa_reviewer" && s.status === "completed"))) ||
            own.some((s) => !(s.status === "completed" || (s.status === "skipped" && s.skip_reason)))
          )
            throw new Error("GP:invalid_input");
        }
      }
      if (patch.status && patch.status !== r.status) {
        next.pauses = 0;
        next.crashes = 0;
      }
      runs.set(runId, next);
    },
    async sendCalendar(runId) {
      sent.push(runId);
      return 1;
    },
    async runCost(runId) {
      return calls.filter((c) => c.runId === runId).reduce((s, c) => s + c.costUsd, 0);
    },
    async listSteps(runId) {
      return [...steps.values()].filter((s) => s.run_id === runId).map((s) => ({ ...s }));
    },
    async getDigestSource(digestId) {
      return seed.digests?.find((d) => d.digestId === digestId) ?? null;
    },
    async claimRun(leaseSeconds) {
      const all = [...runs.values()];
      const cand = all
        .filter(
          (r) =>
            (r.status === "queued" || r.status === "running") &&
            !held(r.lease_until) &&
            (!r.not_before || Date.parse(r.not_before) <= nowMs) &&
            all.filter((o) => o.agency_id === r.agency_id && held(o.lease_until)).length < 2,
        )
        .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))[0];
      if (!cand) return null;
      cand.lease_until = iso(nowMs + leaseSeconds * 1000);
      cand.lease_token = `tok-${++tokens}`;
      return { runId: cand.id, token: cand.lease_token };
    },
    async renewRun(runId, token, leaseSeconds) {
      renewals.push(runId);
      const r = runs.get(runId);
      if (!r || r.lease_token !== token || !held(r.lease_until)) return false;
      r.lease_until = iso(nowMs + leaseSeconds * 1000);
      return true;
    },
    async releaseRun(runId, token, delaySeconds, crashed) {
      const r = runs.get(runId);
      if (!r || r.lease_token !== token) return null;
      releases.push(runId);
      r.lease_until = null;
      r.lease_token = null;
      r.not_before = delaySeconds > 0 ? iso(nowMs + delaySeconds * 1000) : null;
      if (crashed) r.crashes += 1;
      else if (delaySeconds > 0) r.pauses += 1;
      if (FINISHED.has(r.status)) return null;
      const code = r.crashes >= 3 ? "worker_error" : r.pauses >= 40 ? "stalled" : null;
      if (code) Object.assign(r, { status: "failed", error_code: code, pauses: 0, crashes: 0 });
      return code;
    },
    async housekeeping() {
      let failedDigests = 0;
      for (const q of queue.values())
        if (q.status === "pending" && q.attempts >= 3 && !held(q.leaseUntil)) {
          q.status = "failed";
          failedDigests++;
        }
      return { expiredRuns: 0, failedDigests };
    },
    async claimDigest(leaseSeconds) {
      const id = [...queue.entries()].find(([, q]) => q.status === "pending" && q.attempts < 3 && !held(q.leaseUntil))?.[0];
      if (!id) return null;
      const q = queue.get(id)!;
      q.attempts += 1;
      q.leaseUntil = iso(nowMs + leaseSeconds * 1000);
      q.token = `tok-${++tokens}`;
      return { digestId: id, attempt: q.attempts, token: q.token };
    },
    async renewDigest(digestId, token, leaseSeconds) {
      renewals.push(digestId);
      const q = queue.get(digestId);
      if (!q || q.token !== token || !held(q.leaseUntil)) return false;
      q.leaseUntil = iso(nowMs + leaseSeconds * 1000);
      return true;
    },
    async releaseDigest(digestId, token, delaySeconds) {
      const q = queue.get(digestId);
      if (!q || q.token !== token) return;
      q.leaseUntil = delaySeconds > 0 ? iso(nowMs + delaySeconds * 1000) : null;
      q.token = null;
    },
    async claimNotificationEmails(limit) {
      emailClaims += 1;
      const out: EmailJob[] = [];
      for (const e of seed.emails ?? []) {
        const st = emailState.get(e.id)!;
        if (out.length >= limit || st.sent || st.attempts >= 3) continue;
        if (st.lastMs !== null && nowMs - st.lastMs < 60_000) continue;
        st.attempts += 1;
        st.lastMs = nowMs;
        out.push(e);
      }
      return out;
    },
    async markNotificationEmailed(id) {
      const st = emailState.get(id);
      if (st) st.sent = true;
    },
    async getAccountToken(clientId, platform) {
      tokenReads.push(`${clientId}:${platform}`);
      const a = [...accounts.values()].find((x) => x.clientId === clientId && x.platform === platform);
      return a ? { id: a.id, externalId: a.externalId, handle: a.handle, status: a.status, token: a.token } : null;
    },
    async markAccountExpired(id) {
      expired.push(id);
      const a = accounts.get(id);
      if (a) a.status = "expired";
    },
    async setMetaSecret(secret) {
      metaSecret = secret;
    },
    async claimMetaDeletions(limit) {
      return [...deletions.entries()]
        .filter(([, d]) => d.status === "pending")
        .slice(0, limit)
        .map(([id, d]) => ({ id, signedRequest: d.signedRequest }));
    },
    async finishMetaDeletion(id, metaUserId) {
      const d = deletions.get(id);
      if (!d || d.status !== "pending") return 0;
      if (!metaUserId) {
        d.status = "invalid";
        return 0;
      }
      let n = 0;
      for (const [key, a] of accounts) {
        if (a.metaUserId !== metaUserId) continue;
        accounts.delete(key);
        n++;
      }
      d.status = "done";
      return n;
    },
    // Connected CRMs and ERPs: none, unless a test replaces these.
    async claimSystem() {
      return null;
    },
    async finishSystem() {
      return false;
    },
    async staleSystems() {
      return [];
    },
    async systemReminders() {
      return 0;
    },
    async clearExpiredChoices() {
      let n = 0;
      for (const [id, c] of choices) {
        if (Date.parse(c.expiresAt) > nowMs) continue;
        choices.delete(id);
        n++;
      }
      return n;
    },
    async pastCalendar(_clientId, channel) {
      return seed.past?.[channel] ?? [];
    },
    async recordDigest(digestId, rec) {
      digests.set(digestId, rec);
      const q = queue.get(digestId);
      if (q) q.status = rec.status;
      if (rec.model) calls.push({ stepId: null, runId: null, purpose: "digest", model: rec.model, costUsd: rec.costUsd ?? 0 });
    },
  };

  /** Test-only: what a user's cancel_run does. */
  function cancel(runId: string) {
    const r = runs.get(runId)!;
    r.status = "cancelled";
    for (const s of steps.values()) if (s.run_id === runId && (s.status === "queued" || s.status === "running")) s.status = "cancelled";
  }
  /** Test-only: what a user's answer_run does. */
  function answer(runId: string, answers: string[]) {
    const r = runs.get(runId)!;
    r.answers = answers;
    r.status = "running";
    r.lease_until = null;
    r.not_before = null;
  }
  /** Test-only: moves the clock forward. */
  function advance(ms: number) {
    nowMs += ms;
  }

  return { store, runs, steps, calls, sent, digests, finishes, cancel, answer, advance, queue, renewals, releases, emailState, accounts, expired, deletions, choices, tokenReads, get metaSecret() { return metaSecret; }, get emailClaims() { return emailClaims; } };
}

export type ModelReply = ModelResult | ((req: ModelRequest) => ModelResult);

export const okJson = (data: unknown, costUsd = 0.01): ModelResult => ({
  ok: true,
  text: JSON.stringify(data),
  toolCalls: [],
  usage: { tokensIn: 100, tokensOut: 50, costUsd },
  latencyMs: 5,
});

export const modelError = (error: Extract<ModelResult, { ok: false }>["error"], costUsd: number | null = null): ModelResult => ({
  ok: false,
  error,
  usage: costUsd == null ? null : { tokensIn: 100, tokensOut: 50, costUsd },
  latencyMs: 5,
});

/** A callModel that answers from a script; a function reply sees the request. */
export function scriptedModel(replies: ModelReply[] | ((req: ModelRequest) => ModelResult)) {
  const requests: ModelRequest[] = [];
  const queue = Array.isArray(replies) ? [...replies] : null;
  const fn = (async (req: ModelRequest) => {
    requests.push(req);
    const r = queue ? queue.shift() : (replies as (req: ModelRequest) => ModelResult);
    if (!r) throw new Error("scriptedModel: no reply left");
    return typeof r === "function" ? r(req) : r;
  }) as typeof callModel;
  return { fn, requests };
}
