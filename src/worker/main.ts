// The background worker process: `node worker.mjs` in the production image, or
// `npm run worker:local` in development. It reads the service-role key (README rule 6) and works
// on runs and digests from the database queue until it is told to stop.
import { callModel } from "@/lib/ai/openrouter";
import { readMetaEnv } from "@/lib/meta/env";
import {
  CHECK_READ_TIMEOUT_MS,
  DEFAULT_DIGEST_CONCURRENCY,
  DEFAULT_RUN_CONCURRENCY,
  HOUSEKEEPING_EVERY_MS,
  LEASE_SECONDS,
  POLL_MS,
  RENEW_EVERY_MS,
  RETRY_DELAY_SECONDS,
} from "./core/limits";
import { approvalUpkeep, cleanupPreviews, runApprovalPreviews } from "./approvals/job";
import { createApprovalStore } from "./approvals/store";
import { accountReaderFor } from "./core/account-check";
import { createQueueWorker } from "./core/queue-worker";
import { createHeartbeat, HEARTBEAT_EVERY_MS } from "./heartbeat";
import { readMailEnv, readPdfEnv, readWorkerEnv } from "./env";
import { createResendMailer } from "./mail/resend";
import { createChromiumRenderer } from "./pdf/chromium";
import { runPdfExport } from "./pdf/job";
import { createPdfStore } from "./pdf/store";
import { createSupabaseStore } from "./store/supabase-store";

function positiveInt(v: string | undefined, fallback: number): number {
  const n = Number.parseInt(v ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

const log = (line: string) => console.log(`[worker] ${new Date().toISOString()} ${line}`);
const message = (e: unknown) => (e instanceof Error ? e.message : "error");

const env = readWorkerEnv(process.env);
const mail = readMailEnv(process.env);
const pdfEnv = readPdfEnv(process.env);
const meta = readMetaEnv(process.env);
const approvals = { store: createApprovalStore(env), log };
const pdfStore = pdfEnv ? createPdfStore(env) : null;
const pdfRender = pdfEnv ? createChromiumRenderer({ executablePath: pdfEnv.chromiumPath, allowedOrigins: pdfEnv.allowedOrigins }) : null;
const worker = createQueueWorker(
  { store: createSupabaseStore(env), callModel, accountReader: accountReaderFor(meta) },
  {
    runConcurrency: positiveInt(process.env.WORKER_RUN_CONCURRENCY, DEFAULT_RUN_CONCURRENCY),
    digestConcurrency: positiveInt(process.env.WORKER_DIGEST_CONCURRENCY, DEFAULT_DIGEST_CONCURRENCY),
    meta: {
      env: meta,
      fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(CHECK_READ_TIMEOUT_MS) }),
    },
    mailer: mail ? createResendMailer(mail) : undefined,
    pdf:
      pdfEnv && pdfStore && pdfRender
        ? { runOnce: () => runPdfExport({ store: pdfStore, render: pdfRender, baseUrl: pdfEnv.baseUrl, log }) }
        : undefined,
    approvals: {
      runOnce: (shouldStop) => runApprovalPreviews({ ...approvals, shouldStop }),
      cleanup: () => cleanupPreviews(approvals),
      upkeep: () => approvalUpkeep(approvals),
    },
    leaseSeconds: LEASE_SECONDS,
    renewEveryMs: RENEW_EVERY_MS,
    retryDelaySeconds: RETRY_DELAY_SECONDS,
    log,
  },
);

const tick = () => worker.tick().catch((e) => log(`poll failed: ${message(e)}`));
const housekeeping = () => worker.housekeeping().catch((e) => log(`housekeeping failed: ${message(e)}`));
const beat = createHeartbeat(env, process.env.HOSTNAME || "worker", new Date());
const heartbeat = () => beat().catch((e) => log(`heartbeat failed: ${message(e)}`));
const alive = setInterval(heartbeat, HEARTBEAT_EVERY_MS);
void heartbeat();
const poll = setInterval(tick, POLL_MS);
const house = setInterval(housekeeping, HOUSEKEEPING_EVERY_MS);
void housekeeping();
void tick();
log(mail ? "started (run emails on)" : "started (run emails off: set RESEND_API_KEY, EMAIL_FROM and SITE_URL)");
log(meta ? "account check on" : "account check off: set META_APP_ID and META_APP_SECRET");
log(pdfEnv ? "PDF export on" : "PDF export off: set CHROMIUM_PATH and PDF_BASE_URL (or SITE_URL)");

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  clearInterval(alive);
  clearInterval(poll);
  clearInterval(house);
  log(`${signal}: finishing in-flight work`);
  await worker.stop();
  log("stopped");
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
