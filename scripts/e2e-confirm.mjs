// Runs the email-confirmation e2e (e2e/confirm/) against the local Supabase
// stack with confirmations ON, then restores the normal stack (confirmations
// OFF, as committed in supabase/config.toml). Confirmations are switched with
// the CLI's environment override, so config.toml is never edited.
//
//   npm run e2e:confirm
//
// Stop any server on :3000 first (or leave a production server running there:
// it is reused). Local data survives (`supabase stop` keeps the volume).
import { spawnSync } from "node:child_process";

function run(cmd, env = {}) {
  console.log(`\n$ ${cmd}`);
  const r = spawnSync(cmd, {
    stdio: "inherit",
    shell: true,
    env: { ...process.env, ...env },
  });
  return r.status ?? 1;
}

const confirmEnv = {
  SUPABASE_AUTH_EMAIL_ENABLE_CONFIRMATIONS: "true",
  // Local Mailpit only; avoids the hourly email cap during repeated runs.
  SUPABASE_AUTH_RATE_LIMIT_EMAIL_SENT: "100",
};

let status = 1;
try {
  if (run("npx supabase stop") !== 0) throw new Error("supabase stop failed");
  if (run("npx supabase start", confirmEnv) !== 0)
    throw new Error("supabase start (confirmations on) failed");
  status = run("npx playwright test", { E2E_CONFIRM: "1" });
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
} finally {
  run("npx supabase stop");
  if (run("npx supabase start") !== 0) {
    console.error("Could not restart the normal stack: run `npx supabase start`.");
    status = 1;
  }
}
process.exit(status);
