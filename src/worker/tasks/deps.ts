import { callModel } from "@/lib/ai/openrouter";
import type { RunStore } from "../core/types";
import { readWorkerEnv } from "../env";
import { createSupabaseStore } from "../store/supabase-store";

// The store every Trigger.dev task uses: Postgres with the service role (README rule 6).
export function workerStore(): RunStore {
  return createSupabaseStore(readWorkerEnv(process.env));
}

export { callModel };
