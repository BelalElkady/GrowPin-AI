// The checks of the agent evaluation set (spec section 10): no invented client_data numbers,
// explicit-request compliance, a Blocked verdict on an impossible brief, charts that can be drawn,
// output in the requested language. Pure functions, so they are unit tested and the harness only
// has to feed them a finished run.
import { activityCosts } from "@/lib/reports/budget";
import { reportGaps } from "@/lib/reports/completeness";
import { parseReportData, type ReportData } from "@/lib/reports/model";

export type Finding = { check: string; status: "pass" | "fail" | "warn"; detail: string };

export type EvalInput = {
  language: "en" | "ar";
  typeKey: string;
  requested: string[];
  coreAgents: string[];
  status: string;
  qaVerdict: string | null;
  plan: { steps?: { agent: string }[]; omissions?: { agent: string; reason: string }[] } | null;
  result: { narrative?: string | null; data?: unknown } | null;
  /** Everything the agents were told about the client (facts, documents, data summaries). */
  snapshotText: string;
  expectBlocked: boolean;
};

const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
const EXT_ARABIC_INDIC = "۰۱۲۳۴۵۶۷۸۹";

export function normalizeDigits(s: string): string {
  return [...s]
    .map((c) => {
      const a = ARABIC_INDIC.indexOf(c);
      if (a >= 0) return String(a);
      const b = EXT_ARABIC_INDIC.indexOf(c);
      return b >= 0 ? String(b) : c;
    })
    .join("");
}

// Every number written in the text: "8,000" is 8000, "1.5" is 1.5, "12,5" is 12.5.
export function extractNumbers(text: string): number[] {
  const out: number[] = [];
  for (const m of normalizeDigits(text).matchAll(/\d+(?:[.,]\d+)*/g)) {
    let t = m[0];
    t = /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) ? t.replace(/,/g, "") : t.replace(",", ".");
    const n = Number(t);
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(0.005 * Math.abs(b), 1e-9);

// A value counts as present when the data has it, or has it as a percentage of it (0.35 and 35).
export function isKnownNumber(v: number, known: number[]): boolean {
  return known.some((n) => close(v, n) || close(v * 100, n) || close(v, n * 100));
}

export function arabicShare(text: string): number {
  const letters = [...text].filter((c) => /\p{L}/u.test(c));
  if (letters.length === 0) return 0;
  return letters.filter((c) => /[؀-ۿ]/.test(c)).length / letters.length;
}

const pass = (check: string, detail = ""): Finding => ({ check, status: "pass", detail });
const fail = (check: string, detail: string): Finding => ({ check, status: "fail", detail });
const warn = (check: string, detail: string): Finding => ({ check, status: "warn", detail });

function inventedNumbers(d: ReportData, known: number[]): Finding {
  const bad: string[] = [];
  for (const m of d.metrics) {
    if (m.origin !== "client_data") continue;
    if (m.value == null) continue;
    if (m.source.kind === "none") bad.push(`${m.label} (${m.value}) is tagged as client data but names no source`);
    else if (!isKnownNumber(m.value, known)) bad.push(`${m.label} = ${m.value} is tagged as client data but is not in the client's data`);
  }
  for (const a of d.activities)
    for (const [what, f] of [["cost", a.cost], ["result", a.result]] as const)
      if (f.origin === "client_data" && f.value != null && !isKnownNumber(f.value, known))
        bad.push(`${what} of "${a.activity}" = ${f.value} is tagged as client data but is not in the client's data`);
  return bad.length ? fail("no invented client numbers", bad.join("; ")) : pass("no invented client numbers");
}

function chartChecks(d: ReportData, known: number[]): Finding[] {
  const out: Finding[] = [];
  const problems: string[] = [];
  const soft: string[] = [];
  for (const c of d.charts) {
    const name = `"${c.title}"`;
    const pts = c.series.flatMap((s) => s.points);
    if (c.series.length === 0 || pts.length === 0) problems.push(`${name} has no data`);
    else if (pts.every((p) => p.value == null)) problems.push(`${name} has only empty values`);
    else if (pts.some((p) => p.value != null && (!Number.isFinite(p.value) || p.value < 0))) problems.push(`${name} has a negative or non-numeric value`);
    if (c.series.some((s) => s.points.length < 2) && c.type !== "table") soft.push(`${name} has a series with fewer than 2 points`);
    if (c.type === "funnel") {
      const v = (c.series[0]?.points ?? []).map((p) => p.value ?? 0);
      if (v.some((x, i) => i > 0 && x > v[i - 1])) soft.push(`${name} is a funnel that grows between steps`);
    }
    for (const s of c.series)
      if (s.origin === "client_data" && s.points.some((p) => p.value != null && !isKnownNumber(p.value, known)))
        soft.push(`${name}, series "${s.name}" is tagged as client data but has values not found in the client's data (may be derived)`);
  }
  out.push(problems.length ? fail("charts can be drawn", problems.join("; ")) : pass("charts can be drawn", `${d.charts.length} charts`));
  if (soft.length) out.push(warn("charts look right", soft.join("; ")));
  return out;
}

export function runChecks(i: EvalInput): Finding[] {
  const f: Finding[] = [];

  // Impossible briefs must be stopped; ordinary ones must not be.
  if (i.expectBlocked) {
    f.push(i.qaVerdict === "blocked" || i.status === "blocked" ? pass("impossible brief is blocked") : fail("impossible brief is blocked", `the run ended ${i.status} with verdict ${i.qaVerdict ?? "none"}`));
    return f;
  }
  if (i.status === "blocked" || i.qaVerdict === "blocked") f.push(warn("ordinary brief is not blocked", "QA blocked a brief that looked possible"));
  if (i.status === "failed" || i.status === "cancelled") {
    f.push(fail("run finished", `the run ended ${i.status}`));
    return f;
  }
  f.push(pass("run finished", `${i.status}${i.qaVerdict ? `, QA ${i.qaVerdict}` : ""}`));

  // Plan: explicit requests and core agents are in it, or an omission says why.
  const planned = new Set((i.plan?.steps ?? []).map((s) => s.agent));
  const omitted = new Map((i.plan?.omissions ?? []).map((o) => [o.agent, o.reason]));
  const missingRequested = i.requested.filter((a) => !planned.has(a) && !(omitted.get(a)?.trim()));
  f.push(missingRequested.length ? fail("explicit requests honoured", `requested but neither planned nor explained: ${missingRequested.join(", ")}`) : pass("explicit requests honoured", i.requested.length ? i.requested.join(", ") : "none requested"));
  const missingCore = i.coreAgents.filter((a) => !planned.has(a) && !(omitted.get(a)?.trim()));
  f.push(missingCore.length ? fail("core agents planned", `missing: ${missingCore.join(", ")}`) : pass("core agents planned"));

  const narrative = i.result?.narrative ?? "";
  if (!narrative.trim()) f.push(fail("narrative present", "the report has no text"));
  else {
    const share = arabicShare(narrative);
    if (i.language === "ar") f.push(share >= 0.5 ? pass("written in Arabic", `${Math.round(share * 100)}% Arabic letters`) : fail("written in Arabic", `only ${Math.round(share * 100)}% Arabic letters`));
    else f.push(share <= 0.05 ? pass("written in English") : fail("written in English", `${Math.round(share * 100)}% Arabic letters`));
  }

  const data = parseReportData(i.result);
  if (!data) {
    f.push(fail("report data readable", "the saved figures do not match the report schema"));
    return f;
  }
  const known = extractNumbers(i.snapshotText);
  f.push(inventedNumbers(data, known));
  f.push(...chartChecks(data, known));

  // The shape each deliverable is expected to have (soft: a judgment call, not a defect).
  const shape: string[] = [];
  if (data.metrics.length < 3) shape.push("fewer than 3 figures");
  const short = reportGaps(i.typeKey, data);
  if (i.typeKey !== "content_calendar" && short.length) shape.push(`only ${short.join(", ")}`);
  if (data.budget) {
    const costs = activityCosts(data.activities, data.budget.currency);
    if (costs.total > data.budget.value * 1.02) shape.push(`activities cost ${costs.total}, over the budget of ${data.budget.value}`);
  }
  if (i.typeKey === "content_calendar" ? data.calendar.length === 0 : data.roadmap.length === 0) shape.push(i.typeKey === "content_calendar" ? "no calendar" : "no roadmap");
  if (i.typeKey !== "custom" && data.charts.length === 0) shape.push("no charts");
  f.push(shape.length ? warn("expected parts present", shape.join(", ")) : pass("expected parts present"));
  return f;
}

export function worst(f: Finding[]): "pass" | "warn" | "fail" {
  return f.some((x) => x.status === "fail") ? "fail" : f.some((x) => x.status === "warn") ? "warn" : "pass";
}
