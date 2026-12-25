import type { AiErrorCode } from "@/lib/ai/errors";

// Keep MAX_STEP_ATTEMPTS, DEFAULT_RUN_COST_CEILING_USD and RETRYABLE in step with
// supabase/migrations/20261123000100_runs.sql.
export const MAX_STEP_ATTEMPTS = 3;
export const DEFAULT_RUN_COST_CEILING_USD = 2;
export const CONTEXT_CHAR_BUDGET = 60_000;
export const DIGEST_SOURCE_CHAR_BUDGET = 40_000;
export const CLARIFICATION_TIMEOUT = "7d";
// The calendar writer: how many batches of posts are written at once, and how much of the client's
// knowledge each batch is given (the whole of it would be paid for once per batch).
export const CALENDAR_PARALLEL = 3;
export const CALENDAR_CONTEXT_CHARS = 24_000;
// Long Arabic outputs of 8,000+ tokens can take minutes; the worker is not bound by a web
// request's time limit, so it gives the model far longer than the admin test panel does.
export const MODEL_TIMEOUT_MS = 300_000;

// The account check's agent loop (src/worker/agent/loop.ts): tool calls and model turns per check, its
// cost cap, and the most characters of one tool result the model is given.
export const MAX_TOOL_CALLS = 8;
export const MAX_MODEL_TURNS = 10;
export const CHECK_COST_CAP_USD = 0.15;
export const TOOL_RESULT_CHARS = 8_000;
// A running step is reclaimed after STALE_STEP_MINUTES and nothing renews it, so a whole check must fit
// in that: MAX_MODEL_TURNS turns of CHECK_TURN_TIMEOUT_MS, and MAX_TOOL_CALLS tools that each make at most
// two reads of CHECK_READ_TIMEOUT_MS, come to 9.3 minutes; the starting figures,
// read first, add two reads: 9.7. (A turn is a few hundred tokens: seconds.)
export const CHECK_TURN_TIMEOUT_MS = 40_000;
export const CHECK_READ_TIMEOUT_MS = 10_000;

// A step left running with no finish for this long is taken over (worker_claim_step, keep in step).
export const STALE_STEP_MINUTES = 10;
// A run released this many times with a delay (retry later) fails as stalled: 40 x 30 s outlasts
// a stale step's reclaim (STALE_STEP_MINUTES) plus one model call (MODEL_TIMEOUT_MS).
export const MAX_PAUSES = 40;

// The worker process (src/worker/main.ts) and its database queue.
export const LEASE_SECONDS = 120;
export const RENEW_EVERY_MS = 30_000;
export const POLL_MS = 2_000;
export const RETRY_DELAY_SECONDS = 30;
export const HOUSEKEEPING_EVERY_MS = 600_000;
export const DEFAULT_RUN_CONCURRENCY = 4;
export const DEFAULT_DIGEST_CONCURRENCY = 2;

export type StepError = AiErrorCode | "invalid_plan" | "cost_ceiling";

export const RETRYABLE: ReadonlySet<StepError> = new Set<StepError>([
  "rate_limited",
  "upstream",
  "network",
  "timeout",
  "truncated",
  "invalid_output",
  "invalid_plan",
]);

export const FINAL: ReadonlySet<StepError> = new Set<StepError>([
  "not_configured",
  "credits",
  "refused",
  "bad_request",
  "cost_ceiling",
]);
