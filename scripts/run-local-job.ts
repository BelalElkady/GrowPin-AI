// Runs a deliverable run or a digest in-process against the LOCAL Supabase, for e2e tests and
// local development. Usage: npx tsx scripts/run-local-job.ts run <runId> | digest <digestId> | pdf <exportId>
// | previews <linkId> | system <connectionId>
// Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (from `npx supabase status`). It refuses any
// non-local database, so it can never touch the hosted project.
import { pathToFileURL } from "node:url";
import { callModel } from "@/lib/ai/openrouter";
import { readMetaEnv } from "@/lib/meta/env";
import { approvalUpkeep, cleanupPreviews, runApprovalPreviews } from "@/worker/approvals/job";
import { createApprovalStore } from "@/worker/approvals/store";
import { accountReaderFor } from "@/worker/core/account-check";
import { digestSource } from "@/worker/core/digest";
import { driveRun } from "@/worker/core/host";
import { executeStep } from "@/worker/core/step";
import type { Deps } from "@/worker/core/types";
import { readPdfEnv, readWorkerEnv } from "@/worker/env";
import { createChromiumRenderer } from "@/worker/pdf/chromium";
import { runPdfExport } from "@/worker/pdf/job";
import { createPdfStore } from "@/worker/pdf/store";
import { createSupabaseStore } from "@/worker/store/supabase-store";
import { readSystem, refreshForRun } from "@/worker/systems/read";
import { systemReaders } from "@/worker/systems/readers";

export function assertLocalUrl(url: string): void {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error("SUPABASE_URL is not a valid URL.");
  }
  if (host !== "127.0.0.1" && host !== "localhost")
    throw new Error("The local runner works only against a local Supabase (127.0.0.1 or localhost).");
}

async function main(): Promise<string> {
  const [kind, id] = process.argv.slice(2);
  if ((kind !== "run" && kind !== "digest" && kind !== "pdf" && kind !== "previews" && kind !== "system") || !id)
    throw new Error("Usage: run-local-job.ts run <runId> | digest <digestId> | pdf <exportId> | previews <linkId> | system <connectionId>");
  const env = readWorkerEnv(process.env);
  assertLocalUrl(env.supabaseUrl);
  const store = createSupabaseStore(env);

  // "read", "failed", or "none" when another process has it.
  const systems = { store, readers: systemReaders(process.env), log: (line: string) => console.error(line) };
  if (kind === "system") return readSystem(systems, id);

  if (kind === "previews") {
    const store = createApprovalStore(env);
    let claimed = "";
    const deps = {
      store: { ...store, claim: async (seconds: number) => {
        const job = await store.claim(seconds);
        claimed = job?.linkId ?? "";
        return job;
      } },
      log: (line: string) => console.error(line),
    };
    // Works through the whole queue (earlier test links may be ahead), then does the upkeep the
    // worker would. Says how this link's files went: "none" when they were not waiting.
    let state = "none";
    for (;;) {
      const r = await runApprovalPreviews(deps);
      if (r === "none") break;
      if (claimed === id) state = r;
    }
    await approvalUpkeep(deps);
    while ((await cleanupPreviews(deps)) > 0);
    return state;
  }

  if (kind === "pdf") {
    const pdf = readPdfEnv(process.env);
    if (!pdf) throw new Error("pdf needs CHROMIUM_PATH and PDF_BASE_URL");
    const render = createChromiumRenderer({ executablePath: pdf.chromiumPath, allowedOrigins: pdf.allowedOrigins });
    const pdfStore = createPdfStore(env);
    // Works through the whole queue (earlier test exports may be ahead) and reports the best outcome.
    const seen = new Set<string>();
    for (;;) {
      const r = await runPdfExport({ store: pdfStore, render, baseUrl: pdf.baseUrl });
      if (r === "none") break;
      seen.add(r);
    }
    return seen.has("ready") ? "ready" : seen.has("failed") ? "failed" : seen.has("retry") ? "retry" : "none";
  }

  if (kind === "digest") {
    let r: "ok" | "failed" | "retry" = "retry";
    for (let attempt = 1; attempt <= 3 && r === "retry"; attempt++)
      r = await digestSource({ store, callModel }, id, attempt);
    return r;
  }
  const deps: Deps = {
    store,
    callModel,
    accountReader: accountReaderFor(readMetaEnv(process.env)),
    refreshSystems: (clientId) => refreshForRun(systems, clientId),
    runner: { runSpecialists: (specs) => Promise.all(specs.map((s) => executeStep(deps, s))) },
    // No durable wait here: the run stays waiting_for_input and is resumed by running again.
    waitForAnswers: async (runId) => ((await store.getRun(runId))?.answers ? "answered" : "pending"),
  };
  const { state } = await driveRun(deps, id, { pause: async () => {}, finalAttempt: true });
  return state;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    (state) => console.log(state),
    (e: unknown) => {
      console.error(e instanceof Error ? e.message : "failed");
      process.exit(1);
    },
  );
}
