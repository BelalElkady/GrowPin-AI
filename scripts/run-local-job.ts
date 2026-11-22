// Runs a deliverable run or a digest in-process against the LOCAL Supabase, for e2e tests and
// local development. Usage: npx tsx scripts/run-local-job.ts run <runId> | digest <digestId>
// Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (from `npx supabase status`). It refuses any
// non-local database, so it can never touch the hosted project.
import { pathToFileURL } from "node:url";
import { callModel } from "@/lib/ai/openrouter";
import { digestSource } from "@/worker/core/digest";
import { advanceRun } from "@/worker/core/run";
import { executeStep } from "@/worker/core/step";
import type { Deps } from "@/worker/core/types";
import { readWorkerEnv } from "@/worker/env";
import { createSupabaseStore } from "@/worker/store/supabase-store";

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
  if ((kind !== "run" && kind !== "digest") || !id)
    throw new Error("Usage: run-local-job.ts run <runId> | digest <digestId>");
  const env = readWorkerEnv(process.env);
  assertLocalUrl(env.supabaseUrl);
  const store = createSupabaseStore(env);

  if (kind === "digest") {
    let r: "ok" | "failed" | "retry" = "retry";
    for (let attempt = 1; attempt <= 3 && r === "retry"; attempt++)
      r = await digestSource({ store, callModel }, id, attempt);
    return r;
  }
  const deps: Deps = {
    store,
    callModel,
    runner: { runSpecialists: (specs) => Promise.all(specs.map((s) => executeStep(deps, s))) },
    // No durable wait here: the run stays waiting_for_input and is resumed by running again.
    waitForAnswers: async (runId) => ((await store.getRun(runId))?.answers ? "answered" : "pending"),
  };
  let state = "retry_later";
  for (let i = 0; i < 10 && state === "retry_later"; i++) state = (await advanceRun(deps, id)).state;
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
