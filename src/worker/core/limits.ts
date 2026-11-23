import type { AiErrorCode } from "@/lib/ai/errors";

// Keep MAX_STEP_ATTEMPTS, DEFAULT_RUN_COST_CEILING_USD and RETRYABLE in step with
// supabase/migrations/20261123000100_runs.sql.
export const MAX_STEP_ATTEMPTS = 3;
export const DEFAULT_RUN_COST_CEILING_USD = 2;
export const CONTEXT_CHAR_BUDGET = 60_000;
export const DIGEST_SOURCE_CHAR_BUDGET = 40_000;
export const CLARIFICATION_TIMEOUT = "7d";
// Long Arabic outputs of 8,000+ tokens can take minutes; the worker is not bound by a web
// request's time limit, so it gives the model far longer than the admin test panel does.
export const MODEL_TIMEOUT_MS = 300_000;

// A step left running with no finish for this long is taken over (worker_claim_step, keep in step).
export const STALE_STEP_MINUTES = 10;
// While a run asks to retry later, the host pauses this long between passes, at most
// MAX_PAUSES times: long enough for a stale step to be reclaimed and its call to time out.
export const PAUSE_SECONDS = 30;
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
