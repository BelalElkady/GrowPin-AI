// The agent evaluation set (spec section 10), run against the LOCAL stack.
//
//   npm run eval                    the quick set (about 11 runs)
//   npm run eval -- --full          every case (6 clients x 4 deliverables x 2 languages, plus 2)
//   npm run eval -- --only saas_rich.lead_gen_90.ar,impossible.lead_gen_90.en
//
// With OPENROUTER_API_KEY set, the real models answer (this costs money: see the cost line it
// prints). Without it the fake model answers, which only proves the harness and the checks work.
// Results go to eval/out/<time>/ : summary.md, results.json, one file per case, and
// arabic-review.md, the Arabic output the owner signs off by hand (eval/README.md).
// It refuses any non-local database.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createServerClient } from "@supabase/ssr";
import { callModel } from "@/lib/ai/openrouter";
import type { Database, Json } from "@/lib/supabase/database.types";
import { driveRun } from "@/worker/core/host";
import { executeStep } from "@/worker/core/step";
import type { Deps } from "@/worker/core/types";
import { readWorkerEnv } from "@/worker/env";
import { createSupabaseStore } from "@/worker/store/supabase-store";
import { allCases, CLIENTS, matrix, special, type EvalCase } from "../eval/cases";
import { runChecks, worst, type Finding } from "../eval/checks";
import { assertLocalUrl } from "./run-local-job";

const args = process.argv.slice(2);
const flag = (n: string) => args.includes(`--${n}`);
const value = (n: string) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const real = !!process.env.OPENROUTER_API_KEY && process.env.EVAL_FAKE !== "1";
if (!real) process.env.AI_FAKE_TRANSPORT = "1";

const log = (s = "") => console.log(s);
const psql = (sql: string) => execFileSync("docker", ["exec", "supabase_db_growpin", "psql", "-U", "postgres", "-v", "ON_ERROR_STOP=1", "-c", sql], { encoding: "utf8" });

type CaseResult = {
  case: EvalCase;
  runId: string | null;
  status: string;
  qaVerdict: string | null;
  costUsd: number;
  seconds: number;
  findings: Finding[];
  verdict: "pass" | "warn" | "fail";
  narrative: string;
  error?: string;
};

function pick(): EvalCase[] {
  const only = value("only");
  if (only) {
    const ids = new Set(only.split(",").map((s) => s.trim()));
    const found = allCases().filter((c) => ids.has(c.id));
    if (found.length !== ids.size) throw new Error(`Unknown case in --only. Known: ${allCases().map((c) => c.id).join(", ")}`);
    return found;
  }
  return flag("full") ? [...matrix(), ...special()] : allCases().filter((c) => c.quick);
}

async function main() {
  const env = readWorkerEnv(process.env);
  assertLocalUrl(env.supabaseUrl);
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!anon) throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY is not set");
  const cases = pick();
  log(`Evaluation: ${cases.length} cases, ${real ? "REAL models (this costs money)" : "fake model (structure only; set OPENROUTER_API_KEY for a real run)"}`);

  // One agency owner with every sample client.
  const jar = new Map<string, string>();
  const supabase = createServerClient<Database>(env.supabaseUrl, anon, {
    cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (l) => l.forEach(({ name, value }) => jar.set(name, value)) },
  });
  const email = `eval-${Date.now()}@example.com`;
  const { error: suErr } = await supabase.auth.signUp({ email, password: "Passw0rd!x", options: { data: { full_name: "Eval Owner" } } });
  if (suErr) throw new Error(`sign-up failed: ${suErr.message}`);
  const { data: agencyId, error: agErr } = await supabase.rpc("create_agency", { _name: "Eval Agency" });
  if (agErr || !agencyId) throw new Error(`create_agency failed: ${agErr?.message}`);
  psql(`insert into public.agency_plan_grants (agency_id, plan_key, reason) values ('${agencyId}', 'pilot', 'evaluation')`);

  const needed = new Set(cases.map((c) => c.clientId));
  const clientIds = new Map<string, string>();
  for (const c of CLIENTS.filter((c) => needed.has(c.id))) {
    const { data: id, error } = await supabase.rpc("create_client", { _agency: agencyId, _name: c.name });
    if (error || !id) throw new Error(`create_client failed: ${error?.message}`);
    clientIds.set(c.id, id);
    for (const f of c.facts) {
      const { error: fe } = await supabase.rpc("set_client_fact", { _client: id, _field: f.field, _value: f.value as Json, _source: "client_provided" });
      if (fe) throw new Error(`set_client_fact ${f.field} failed: ${fe.message}`);
    }
    // What the sample does not say is answered with "I don't have this", as the start dialog would ask.
    for (const field of ["plan_period", "target", "budget", "currency", "sales_cycle", "sales_process"].filter((k) => !c.facts.some((f) => f.field === k))) {
      const { error: me } = await supabase.rpc("set_client_fact", { _client: id, _field: field, _value: null, _source: "missing" });
      if (me) throw new Error(`set_client_fact ${field} failed: ${me.message}`);
    }
  }

  const store = createSupabaseStore(env);
  const deps: Deps = {
    store,
    callModel,
    runner: { runSpecialists: (specs) => Promise.all(specs.map((s) => executeStep(deps, s))) },
    waitForAnswers: async (runId) => ((await store.getRun(runId))?.answers ? "answered" : "pending"),
  };
  const out = path.join("eval", "out", new Date().toISOString().replace(/[:.]/g, "-"));
  fs.mkdirSync(out, { recursive: true });

  const results: CaseResult[] = [];
  for (const [n, c] of cases.entries()) {
    const t0 = Date.now();
    const base: CaseResult = { case: c, runId: null, status: "error", qaVerdict: null, costUsd: 0, seconds: 0, findings: [], verdict: "fail", narrative: "" };
    try {
      const { data: runId, error } = await supabase.rpc("start_run", {
        _client: clientIds.get(c.clientId)!, _type: c.typeKey, _language: c.language, _brief: c.brief, _requested: c.requested,
      });
      if (error || !runId) throw new Error(`start_run failed: ${error?.message}`);
      base.runId = runId;
      let state = (await driveRun(deps, runId, { pause: async () => {}, finalAttempt: true })).state;
      // A question from the Director is answered the way a busy owner would.
      for (let round = 0; state === "waiting" && round < 2; round++) {
        const run = await store.getRun(runId);
        const qs = Array.isArray(run?.questions) ? run!.questions : [];
        const { error: ae } = await supabase.rpc("answer_run", { _run: runId, _answers: qs.map(() => "Please use your best judgment from the information in the client profile.") });
        if (ae) throw new Error(`answer_run failed: ${ae.message}`);
        state = (await driveRun(deps, runId, { pause: async () => {}, finalAttempt: true })).state;
      }
      const run = await store.getRun(runId);
      if (!run) throw new Error("the run disappeared");
      const type = await store.getDeliverableType(c.typeKey);
      const result = (run.result && typeof run.result === "object" ? run.result : null) as { narrative?: string | null; data?: unknown } | null;
      base.status = run.status;
      base.qaVerdict = run.qa_verdict;
      base.costUsd = await store.runCost(runId);
      base.narrative = result?.narrative ?? "";
      base.findings = runChecks({
        language: c.language,
        typeKey: c.typeKey,
        requested: c.requested,
        coreAgents: type?.coreAgents ?? [],
        status: run.status,
        qaVerdict: run.qa_verdict,
        plan: (run.plan && typeof run.plan === "object" ? run.plan : null) as { steps?: { agent: string }[]; omissions?: { agent: string; reason: string }[] } | null,
        result,
        snapshotText: JSON.stringify(run.context_snapshot ?? {}),
        expectBlocked: c.expectBlocked,
      });
      base.verdict = worst(base.findings);
      fs.writeFileSync(path.join(out, `${c.id}.md`), caseReport(base, JSON.stringify(result?.data ?? null, null, 2)));
    } catch (e) {
      base.error = e instanceof Error ? e.message : "failed";
      base.findings = [{ check: "case ran", status: "fail", detail: base.error }];
    }
    base.seconds = Math.round((Date.now() - t0) / 1000);
    results.push(base);
    log(`  [${n + 1}/${cases.length}] ${c.id.padEnd(42)} ${base.verdict.toUpperCase().padEnd(5)} ${base.status} $${base.costUsd.toFixed(3)} ${base.seconds}s`);
  }

  const total = results.reduce((s, r) => s + r.costUsd, 0);
  const counts = { pass: 0, warn: 0, fail: 0 };
  for (const r of results) counts[r.verdict]++;
  fs.writeFileSync(path.join(out, "results.json"), JSON.stringify({ real, counts, totalCostUsd: total, results: results.map((r) => ({ ...r, narrative: undefined })) }, null, 2));
  fs.writeFileSync(path.join(out, "summary.md"), summary(results, real, total, counts));
  fs.writeFileSync(path.join(out, "arabic-review.md"), arabicReview(results));
  log();
  log(`${counts.pass} passed, ${counts.warn} with warnings, ${counts.fail} failed. Cost $${total.toFixed(2)}. Results: ${out}`);
  if (!real) log("This was the fake model: it proves the harness works, not that the agents are good.");
  if (real && counts.fail > 0) process.exit(1);
}

function caseReport(r: CaseResult, dataJson: string): string {
  const f = r.findings.map((x) => `- **${x.status.toUpperCase()}** ${x.check}${x.detail ? `: ${x.detail}` : ""}`).join("\n");
  return `# ${r.case.id}\n\nStatus ${r.status}, QA ${r.qaVerdict ?? "none"}, cost $${r.costUsd.toFixed(3)}, ${r.seconds}s\n\nBrief: ${r.case.brief}\n\n## Checks\n\n${f}\n\n## Narrative\n\n${r.narrative}\n\n## Report data\n\n\`\`\`json\n${dataJson}\n\`\`\`\n`;
}

function summary(results: CaseResult[], real: boolean, total: number, c: { pass: number; warn: number; fail: number }): string {
  const rows = results.map((r) => `| ${r.case.id} | ${r.verdict} | ${r.status} | ${r.qaVerdict ?? ""} | $${r.costUsd.toFixed(3)} | ${r.findings.filter((x) => x.status !== "pass").map((x) => `${x.status}: ${x.check}`).join("; ")} |`).join("\n");
  return `# Evaluation summary\n\n${real ? "Real models." : "**Fake model: structure only.**"} ${c.pass} passed, ${c.warn} warnings, ${c.fail} failed. Total cost $${total.toFixed(2)}.\n\n| case | result | run status | QA | cost | findings |\n|---|---|---|---|---|---|\n${rows}\n`;
}

// What the owner reads and signs off by hand: Arabic output only, one deliverable at a time.
function arabicReview(results: CaseResult[]): string {
  const ar = results.filter((r) => r.case.language === "ar" && r.narrative);
  if (ar.length === 0) return "# Arabic review\n\nNo Arabic cases ran. Use `npm run eval -- --full`.\n";
  const parts = ar.map(
    (r) => `## ${r.case.id}\n\n- [ ] Reads like natural Arabic, not translated English\n- [ ] Terms and tone suit the client's industry\n- [ ] Numbers and labels are correct and consistent\n- [ ] Approved\n\n<div dir="rtl">\n\n${r.narrative}\n\n</div>\n`,
  );
  return `# Arabic review (owner sign-off)\n\nRead each deliverable below and tick the boxes. Spec section 10: the owner personally signs off Arabic quality for each deliverable type before launch.\n\n${parts.join("\n---\n\n")}`;
}

main().then(
  () => process.exit(0),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : "failed");
    process.exit(1);
  },
);
