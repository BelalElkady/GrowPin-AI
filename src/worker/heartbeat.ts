import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { WorkerEnv } from "./env";

export const HEARTBEAT_EVERY_MS = 30_000;

// Tells the database this worker is alive, so the admin page can show when it was last seen.
export function createHeartbeat(env: WorkerEnv, name: string, startedAt: Date) {
  const db = createClient<Database>(env.supabaseUrl, env.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  return async () => {
    const { error } = await db.rpc("worker_heartbeat", { _name: name, _started_at: startedAt.toISOString() });
    if (error) throw new Error(`heartbeat: ${error.message}`);
  };
}
