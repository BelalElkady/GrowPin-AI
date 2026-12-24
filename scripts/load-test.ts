// Load test against the LOCAL stack: it creates throwaway agencies, drives the real background
// queue, then hammers the website pages with signed-in users and the public share page.
//
//   npm run build && npm run start          (in another terminal; the website on :3000)
//   npx supabase start                      (local database)
//   npm run load:test
//
// It refuses any non-local database (it creates users and runs). Settings (environment):
//   LOAD_USERS=20        agencies, each with one user and one client
//   LOAD_RUNS_EACH=3     runs started per agency for the queue phase
//   LOAD_CONCURRENCY=20  simultaneous page requests
//   LOAD_SECONDS=20      length of the page phase
//   LOAD_RUN_CONCURRENCY=4   how many runs the worker takes at once (as in production)
//   LOAD_MAX_P95_MS=2000     slowest acceptable 95th percentile per route
// Exit code 1 when a limit is broken. Local numbers show relative cost and errors, not the speed of
// the VPS: compare runs on the same machine.
import { execFileSync } from "node:child_process";
import { createServerClient } from "@supabase/ssr";
import { callModel } from "@/lib/ai/openrouter";
import type { Database } from "@/lib/supabase/database.types";
import { LEASE_SECONDS, RENEW_EVERY_MS, RETRY_DELAY_SECONDS } from "@/worker/core/limits";
import { createQueueWorker } from "@/worker/core/queue-worker";
import { readWorkerEnv } from "@/worker/env";
import { createSupabaseStore } from "@/worker/store/supabase-store";
import { assertLocalUrl } from "./run-local-job";
import { summarize, violations, type Summary } from "./load/stats";

const num = (k: string, d: number) => {
  const n = Number(process.env[k]);
  return Number.isFinite(n) && n > 0 ? n : d;
};
const USERS = num("LOAD_USERS", 20);
const RUNS_EACH = num("LOAD_RUNS_EACH", 3);
const CONCURRENCY = num("LOAD_CONCURRENCY", 20);
const SECONDS = num("LOAD_SECONDS", 20);
const RUN_CONCURRENCY = num("LOAD_RUN_CONCURRENCY", 4);
const MAX_P95 = num("LOAD_MAX_P95_MS", 2000);
const BASE = process.env.LOAD_BASE_URL ?? "http://localhost:3000";
const PASSWORD = "Passw0rd!x";

type User = { email: string; agencyId: string; clientId: string; cookie: string; runId?: string };

const line = (s = "") => console.log(s);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function psql(sql: string): void {
  execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });
}

// One signed-in user: a session cookie in the exact format the website's own client writes.
async function makeUser(url: string, anon: string, i: number): Promise<User> {
  const email = `load-${Date.now()}-${i}@example.com`;
  const jar = new Map<string, string>();
  const supabase = createServerClient<Database>(url, anon, {
    cookies: {
      getAll: () => [...jar].map(([name, value]) => ({ name, value })),
      setAll: (list) => list.forEach(({ name, value }) => jar.set(name, value)),
    },
  });
  const { error } = await supabase.auth.signUp({ email, password: PASSWORD, options: { data: { full_name: `Load User ${i}` } } });
  if (error) throw new Error(`sign-up failed: ${error.message}`);
  const { data: agencyId, error: e1 } = await supabase.rpc("create_agency", { _name: `Load Agency ${i}` });
  if (e1 || !agencyId) throw new Error(`create_agency failed: ${e1?.message}`);
  const { data: clientId, error: e2 } = await supabase.rpc("create_client", { _agency: agencyId, _name: `Load Client ${i}` });
  if (e2 || !clientId) throw new Error(`create_client failed: ${e2?.message}`);
  // What the deliverable asks before it starts.
  for (const field of ["target", "budget", "currency"]) {
    const { error: e3 } = await supabase.rpc("set_client_fact", { _client: clientId, _field: field, _value: null, _source: "missing" });
    if (e3) throw new Error(`set_client_fact failed: ${e3.message}`);
  }
  const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  return { email, agencyId, clientId, cookie };
}

async function main() {
  const env = readWorkerEnv(process.env);
  assertLocalUrl(env.supabaseUrl);
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!anon) throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY is not set");
  const health = await fetch(`${BASE}/api/health`).catch(() => null);
  if (!health?.ok) throw new Error(`The website is not answering at ${BASE}. Start it with: npm run build && npm run start`);
  process.env.AI_FAKE_TRANSPORT = "1";

  line(`Setting up ${USERS} agencies...`);
  const users: User[] = [];
  for (let i = 0; i < USERS; i++) users.push(await makeUser(env.supabaseUrl, anon, i));
  // Test agencies get the pilot plan (1000 runs) so plan limits do not get in the way.
  psql(
    `insert into public.agency_plan_grants (agency_id, plan_key, reason) select id, 'pilot', 'load test' from public.agencies where name like 'Load Agency %' and not exists (select 1 from public.agency_plan_grants g where g.agency_id = agencies.id)`,
  );

  // ---------------------------------------------------------------- queue phase
  line(`Queue: starting ${USERS * RUNS_EACH} runs across ${USERS} agencies, worker takes ${RUN_CONCURRENCY} at once...`);
  const runIds: string[] = [];
  for (const u of users) {
    const db = createServerClient<Database>(env.supabaseUrl, anon, {
      cookies: { getAll: () => u.cookie.split("; ").map((c) => ({ name: c.slice(0, c.indexOf("=")), value: c.slice(c.indexOf("=") + 1) })), setAll: () => {} },
    });
    for (let r = 0; r < RUNS_EACH; r++) {
      const { data, error } = await db.rpc("start_run", { _client: u.clientId, _type: "lead_gen_90", _language: r % 2 ? "ar" : "en", _brief: `Load run ${r}`, _requested: [] });
      if (error || !data) throw new Error(`start_run failed: ${error?.message}`);
      runIds.push(data);
      u.runId = data;
    }
  }
  const store = createSupabaseStore(env);
  const worker = createQueueWorker(
    { store, callModel },
    { runConcurrency: RUN_CONCURRENCY, digestConcurrency: 2, leaseSeconds: LEASE_SECONDS, renewEveryMs: RENEW_EVERY_MS, retryDelaySeconds: RETRY_DELAY_SECONDS },
  );
  const started = Date.now();
  const deadline = started + 10 * 60_000;
  let done = 0;
  for (;;) {
    await worker.tick();
    await sleep(300);
    const states = await Promise.all(runIds.map((id) => store.getRun(id)));
    done = states.filter((r) => r && ["completed", "needs_revision", "blocked", "failed", "cancelled"].includes(r.status)).length;
    if (done === runIds.length) break;
    if (Date.now() > deadline) break;
  }
  await worker.stop();
  const queueMs = Date.now() - started;
  const finalRuns = await Promise.all(runIds.map((id) => store.getRun(id)));
  const bad = finalRuns.filter((r) => !r || r.status !== "completed");
  const waits = finalRuns.filter((r) => r?.finished_at).map((r) => new Date(r!.finished_at!).getTime() - new Date(r!.created_at).getTime());
  waits.sort((a, b) => a - b);
  const problems: string[] = [];
  if (done !== runIds.length) problems.push(`queue: only ${done} of ${runIds.length} runs finished in 10 minutes`);
  if (bad.length) problems.push(`queue: ${bad.length} runs did not complete (${[...new Set(bad.map((r) => r?.status ?? "missing"))].join(", ")})`);
  line(`  ${done}/${runIds.length} finished in ${(queueMs / 1000).toFixed(1)} s (${((runIds.length / queueMs) * 1000).toFixed(2)} runs/s); wait p50 ${Math.round(waits[Math.floor(waits.length / 2)] ?? 0)} ms, max ${Math.round(waits[waits.length - 1] ?? 0)} ms`);

  // ---------------------------------------------------------------- pages
  // One share link for the public page.
  const owner = users[0];
  const ownerDb = createServerClient<Database>(env.supabaseUrl, anon, {
    cookies: { getAll: () => owner.cookie.split("; ").map((c) => ({ name: c.slice(0, c.indexOf("=")), value: c.slice(c.indexOf("=") + 1) })), setAll: () => {} },
  });
  const { error: bkErr } = await ownerDb.rpc("save_brand_kit", { _agency: owner.agencyId, _display_name: "Load Studio", _primary: "#112233", _accent: "#ffaa00", _contact: "", _footer: "", _logo_light: null as unknown as string, _logo_dark: null as unknown as string });
  if (bkErr) throw new Error(`save_brand_kit failed: ${bkErr.message}`);
  const { data: token, error: shErr } = await ownerDb.rpc("create_share_link", { _run: owner.runId!, _version: 1, _appendices: false, _expires: null as unknown as string, _override: false });
  if (shErr || !token) throw new Error(`create_share_link failed: ${shErr?.message}`);

  type Target = { name: string; url: string; cookie?: string };
  const targets: Target[] = [
    { name: "health", url: `${BASE}/api/health` },
    { name: "sign-in", url: `${BASE}/en/sign-in` },
    { name: "shared report (public)", url: `${BASE}/en/r/${token}` },
  ];
  for (const u of users)
    for (const [name, path] of [
      ["agency home", ""],
      ["clients list", "/projects"],
      ["client page", `/projects/${u.clientId}`],
      ["runs list", "/runs"],
      ["run page", `/runs/${u.runId}`],
      ["report page", `/runs/${u.runId}/report`],
      ["plan and usage", "/billing"],
    ] as const)
      targets.push({ name, url: `${BASE}/en/app/${u.agencyId}${path}`, cookie: u.cookie });

  line(`Pages: ${CONCURRENCY} at a time for ${SECONDS} s over ${targets.length} addresses...`);
  const samples = new Map<string, { ms: number; ok: boolean }[]>();
  const stopAt = Date.now() + SECONDS * 1000;
  let n = 0;
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async (_, w) => {
      let i = w;
      while (Date.now() < stopAt) {
        const t = targets[(i += CONCURRENCY + 1) % targets.length];
        const t0 = performance.now();
        let ok = false;
        try {
          const res = await fetch(t.url, { headers: t.cookie ? { Cookie: t.cookie } : {}, redirect: "manual" });
          await res.arrayBuffer();
          ok = res.status === 200;
        } catch {
          ok = false;
        }
        const list = samples.get(t.name) ?? [];
        list.push({ ms: performance.now() - t0, ok });
        samples.set(t.name, list);
        n++;
      }
    }),
  );
  line(`  ${n} requests (${(n / SECONDS).toFixed(1)} per second)`);
  line();
  line("route".padEnd(26) + "count".padStart(7) + "errors".padStart(8) + "p50".padStart(8) + "p95".padStart(8) + "p99".padStart(8) + "max".padStart(8));
  const limits = { maxErrorRate: 0, maxP95Ms: MAX_P95 };
  const rows: [string, Summary][] = [...samples].map(([name, s]) => [name, summarize(s)]);
  for (const [name, s] of rows) {
    line(name.padEnd(26) + String(s.count).padStart(7) + String(s.errors).padStart(8) + String(Math.round(s.p50)).padStart(8) + String(Math.round(s.p95)).padStart(8) + String(Math.round(s.p99)).padStart(8) + String(Math.round(s.max)).padStart(8));
    problems.push(...violations(name, s, limits));
  }
  line();
  if (problems.length) {
    line("FAILED:");
    for (const p of problems) line(`  - ${p}`);
    process.exit(1);
  }
  line("Load test passed.");
}

main().then(
  () => process.exit(0),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : "failed");
    process.exit(1);
  },
);
