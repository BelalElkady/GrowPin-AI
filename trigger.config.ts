import { defineConfig } from "@trigger.dev/sdk";

// Background worker (README rule 17). Its environment, set in the Trigger.dev dashboard, holds
// SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and OPENROUTER_API_KEY. The service-role key is never
// set on Vercel (README rule 6).
export default defineConfig({
  project: process.env.TRIGGER_PROJECT_REF ?? "proj_not_configured",
  dirs: ["./src/worker/tasks"],
  runtime: "node-22",
  maxDuration: 900,
  // Step attempts are counted in the database; each task sets its own retry policy.
  retries: { enabledInDev: true, default: { maxAttempts: 1 } },
});
