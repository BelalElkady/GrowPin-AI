// Test helper (not a test): an in-memory RunStore that follows the same claim, finish and
// status rules as the worker RPCs in supabase/migrations/20261123000100_runs.sql.
import type { ModelRequest, ModelResult, callModel } from "@/lib/ai/openrouter";
import type { AgentKind } from "@/lib/ai/schemas";
import { RETRYABLE, type StepError } from "@/worker/core/limits";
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
];

const KINDS: Record<string, AgentKind> = {
  director_plan: "planner",
  director_consolidate: "consolidator",
  qa_reviewer: "qa",
  digest: "digest",
  ...Object.fromEntries(SPECIALISTS.map((k) => [k, "specialist" as const])),
};

export const TYPES: DeliverableType[] = [
  { key: "lead_gen_90", nameEn: "90-day lead generation plan", coreAgents: ["strategy", "paid_media", "crm_automation", "commercial"], active: true },
  { key: "go_to_market", nameEn: "Go-to-market", coreAgents: ["strategy", "commercial"], active: true },
  { key: "paid_ads", nameEn: "Paid ads", coreAgents: ["paid_media", "creative"], active: true },
  { key: "content_calendar", nameEn: "Content calendar", coreAgents: ["content_social", "creative"], active: true },
  { key: "custom", nameEn: "Custom", coreAgents: [], active: true },
];

const FINISHED = new Set(["needs_revision", "blocked", "failed", "cancelled", "completed"]);

export const EMPTY_KNOWLEDGE: ClientKnowledge = { facts: [], documents: [], dataFiles: [], website: null };

export function makeRun(over: Partial<RunRow> = {}): RunRow {
  return {
    id: "run-1",
    agency_id: "agency-1",
    client_id: "client-1",
    type_key: "lead_gen_90",
    language: "en",
    brief: "Grow leads",
    requested_agents: [],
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
    ...over,
  };
}

export type FakeCall = { stepId: string | null; runId: string | null; purpose: "run_step" | "digest"; model: string; costUsd: number };

export function createFakeStore(seed: {
  runs?: RunRow[];
  knowledge?: ClientKnowledge;
  agents?: Partial<Record<string, Partial<AgentConfig>>>;
  digests?: DigestSource[];
} = {}) {
  const runs = new Map<string, RunRow>((seed.runs ?? [makeRun()]).map((r) => [r.id, { ...r }]));
  const steps = new Map<string, StepRow>();
  const calls: FakeCall[] = [];
  const digests = new Map<string, DigestRecord>();
  const finishes: { stepId: string; outcome: StepOutcome }[] = [];
  let seq = 0;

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
          if (
            next.qa_verdict !== "pass" ||
            !own.some((s) => s.agent_key === "qa_reviewer" && s.status === "completed") ||
            own.some((s) => !(s.status === "completed" || (s.status === "skipped" && s.skip_reason)))
          )
            throw new Error("GP:invalid_input");
        }
      }
      runs.set(runId, next);
    },
    async setWait(runId, tokenId) {
      const r = runs.get(runId);
      if (r?.status !== "waiting_for_input") throw new Error("GP:invalid_input");
      waits.set(runId, tokenId);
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
    async recordDigest(digestId, rec) {
      digests.set(digestId, rec);
      if (rec.model) calls.push({ stepId: null, runId: null, purpose: "digest", model: rec.model, costUsd: rec.costUsd ?? 0 });
    },
  };
  const waits = new Map<string, string>();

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
    waits.delete(runId);
  }

  return { store, runs, steps, calls, digests, finishes, waits, cancel, answer };
}

export type ModelReply = ModelResult | ((req: ModelRequest) => ModelResult);

export const okJson = (data: unknown, costUsd = 0.01): ModelResult => ({
  ok: true,
  text: JSON.stringify(data),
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
