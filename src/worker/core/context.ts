import { FIELDS } from "@/lib/knowledge/fields";
import { planBudget, type PlanBudget } from "@/lib/reports/budget";
import { playbookOf, type PlaybookKey } from "@/lib/runs/playbook";
import { computeGaps, type FactRow } from "@/lib/knowledge/gaps";
import en from "../../../messages/en.json";
import { CONTEXT_CHAR_BUDGET } from "./limits";
import { renderSystems, type RunSystem } from "./sales-figures";
import type { ClientKnowledge, DigestFact } from "./types";

// What every agent of a run is given, stored with the run so the run can be reproduced.
// It holds only what the knowledge base already stores in safe form: profile facts, document
// text or digests, masked data-file summaries and previews, and website text (README rule 13).
export type Snapshot = {
  version: 1;
  typeKey: string;
  brief: string;
  requested: string[];
  facts: { label: string; value: string; source: string }[];
  missing: string[];
  /** The project's currency. Absent in snapshots stored before projects had one. */
  currency?: string | null;
  /** What the whole plan may spend. Absent in snapshots stored before plans were checked against it. */
  budget?: PlanBudget | null;
  /** The go-to-market playbook this run follows. Absent for other deliverables, and in snapshots stored before there were any. */
  playbook?: PlaybookKey;
  /** The profile holds links to social pages, which nobody opens. Absent without links, and in snapshots stored before this. */
  socialLinks?: true;
  /** Totals of the connected CRM or ERP. Absent when there is none, and in snapshots stored before there were any. */
  systems?: RunSystem[];
  documents: { fileName: string; digest: string[] | null; text: string | null }[];
  dataFiles: { fileName: string; kind: string; period: string | null; summary: string; preview: string }[];
  website: { url: string; fetchedAt: string; text: string } | null;
};

const TRUNCATED = " [truncated]";
const SUMMARY_CHARS = 4_000;
const OLD_FIGURES_MS = 30 * 86_400_000;
const PREVIEW_ROWS = 21; // header plus 20 rows

const fieldLabels = en.knowledge.fields as Record<string, { label: string }>;
const sourceLabels = en.knowledge.sources as Record<string, string>;
const label = (field: string) => fieldLabels[field]?.label ?? field;

function formatValue(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.map(formatValue).filter(Boolean).join(", ");
  return JSON.stringify(v);
}

function formatFact(f: DigestFact): string {
  const s = f.source ?? {};
  const where = [
    s.page != null ? `page ${s.page}` : null,
    s.sheet ? `sheet ${s.sheet}` : null,
    s.column ? `column ${s.column}` : null,
    s.url ? s.url : null,
  ].filter(Boolean);
  return where.length ? `${f.text} (${where.join(", ")})` : f.text;
}

function formatPreview(preview: unknown): string {
  if (!Array.isArray(preview)) return "";
  return preview
    .slice(0, PREVIEW_ROWS)
    .map((row) => (Array.isArray(row) ? row.map((c) => formatValue(c)).join(" | ") : ""))
    .join("\n");
}

function clip(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, Math.max(0, max - TRUNCATED.length)) + TRUNCATED;
}

export function buildSnapshot(k: ClientKnowledge, brief: string, typeKey: string, requested: string[], now = new Date()): Snapshot {
  const order = new Map(FIELDS.map((f, i) => [f.key, i]));
  const facts = k.facts
    .filter((f) => f.source !== "missing" && formatValue(f.value) !== "")
    .sort((a, b) => (order.get(a.field) ?? 99) - (order.get(b.field) ?? 99))
    .map((f) => ({ label: label(f.field), value: formatValue(f.value), source: sourceLabels[f.source] ?? f.source }));
  // Required fields with no answer, and optional ones the person said they do not have.
  const gaps = computeGaps(k.facts as FactRow[]).filter((g) => g.reason !== "outdated");
  const said = k.facts.filter((f) => f.source === "missing" && !gaps.some((g) => g.key === f.field));
  const missing = [...gaps.map((g) => g.key), ...said.map((f) => f.field)].map(label);
  const currency = k.facts.find((f) => f.field === "currency")?.value;

  const playbook = playbookOf(typeKey, k.facts.find((f) => f.field === "business_model")?.value);

  const snap: Snapshot = {
    version: 1,
    typeKey,
    brief: brief.trim(),
    requested: [...requested],
    facts,
    missing,
    currency: typeof currency === "string" ? currency : null,
    budget: planBudget(typeKey, k.facts),
    ...(playbook ? { playbook } : {}),
    ...(k.facts.some((f) => f.field === "social_profiles" && f.source !== "missing" && formatValue(f.value) !== "") ? { socialLinks: true as const } : {}),
    ...(k.systems.length
      ? { systems: k.systems.map((s) => ({ ...s, old: now.getTime() - Date.parse(s.readAt) > OLD_FIGURES_MS })) }
      : {}),
    documents: k.documents.map((d) =>
      d.digest && d.digest.length
        ? { fileName: d.fileName, digest: d.digest.map(formatFact), text: null }
        : { fileName: d.fileName, digest: null, text: d.text ?? "" },
    ),
    dataFiles: k.dataFiles.map((f) => ({
      fileName: f.fileName,
      kind: f.kind,
      period: f.periodStart || f.periodEnd ? `${f.periodStart ?? "?"} to ${f.periodEnd ?? "?"}` : null,
      summary: clip(f.summary == null ? "" : JSON.stringify(f.summary), SUMMARY_CHARS),
      preview: formatPreview(f.preview),
    })),
    website: k.website ? { ...k.website } : null,
  };
  return fitBudget(snap);
}

// Cut the long parts (document texts, data-file summaries and previews, website text) by the
// same proportion so the whole context fits the budget. Profile, digests and brief are kept.
function fitBudget(s: Snapshot): Snapshot {
  if (renderContext(s, Infinity).length <= CONTEXT_CHAR_BUDGET) return s;
  const longs = [
    ...s.documents.map((d) => d.text?.length ?? 0),
    ...s.dataFiles.flatMap((f) => [f.summary.length, f.preview.length]),
    s.website?.text.length ?? 0,
  ];
  const total = longs.reduce((a, b) => a + b, 0);
  const emptied: Snapshot = {
    ...s,
    documents: s.documents.map((d) => (d.text != null ? { ...d, text: "" } : d)),
    dataFiles: s.dataFiles.map((f) => ({ ...f, summary: "", preview: "" })),
    website: s.website ? { ...s.website, text: "" } : null,
  };
  const pieces = longs.filter((n) => n > 0).length;
  const available = Math.max(0, CONTEXT_CHAR_BUDGET - renderContext(emptied, Infinity).length - pieces * TRUNCATED.length - 100);
  const ratio = total > 0 ? Math.min(1, available / total) : 1;
  const cut = (t: string) => {
    const keep = Math.floor(t.length * ratio);
    return keep >= t.length ? t : t.slice(0, keep) + TRUNCATED;
  };
  return {
    ...s,
    documents: s.documents.map((d) => (d.text != null ? { ...d, text: cut(d.text) } : d)),
    dataFiles: s.dataFiles.map((f) => ({ ...f, summary: cut(f.summary), preview: cut(f.preview) })),
    website: s.website ? { ...s.website, text: cut(s.website.text) } : null,
  };
}

export function renderContext(s: Snapshot, budget = CONTEXT_CHAR_BUDGET): string {
  const out: string[] = [];
  // The brief and requested agents come first so no cut can ever drop them.
  out.push("BRIEF", s.brief || "(no brief was given)");
  out.push("", "REQUESTED AGENTS", s.requested.length ? s.requested.join(", ") : "none");
  out.push("", "CLIENT PROFILE");
  for (const f of s.facts) out.push(`- ${f.label}: ${f.value} [${f.source}]`);
  for (const m of s.missing) out.push(`- ${m}: [missing]`);
  if (!s.facts.length && !s.missing.length) out.push("No profile facts were provided.");

  if (s.socialLinks)
    out.push(
      "",
      "SOCIAL PROFILE LINKS",
      `The profile lists links under "${label("social_profiles")}". Nobody opened these pages: the links only say where the client is present. Never write that these pages were read, reviewed or analysed, and never state their followers, views, posting habits or what works there, unless another part of what you are given says so (a connected account, a document, a data file, the website or the brief).`,
    );

  if (s.currency)
    out.push(
      "",
      "MONEY",
      `The project works in ${s.currency}. Give every amount of money in ${s.currency}. Never convert an amount given in another currency: quote it as it is and say so.`,
      ...(s.budget ? [`The budget for this whole plan, from start to end, is ${s.budget.value} ${s.budget.currency}. All costs together must fit it.`] : []),
    );

  const systems = renderSystems(s.systems);
  if (systems.length) out.push("", ...systems);

  out.push("", "DOCUMENTS");
  if (!s.documents.length) out.push("No documents were provided.");
  for (const d of s.documents) {
    out.push(`## ${d.fileName}`);
    if (d.digest) out.push("Key facts (AI digest of the document):", ...d.digest.map((f) => `- ${f}`));
    else out.push(d.text || "(no text could be read from this document)");
  }

  out.push("", "DATA FILES");
  if (!s.dataFiles.length) out.push("No data files were provided.");
  for (const f of s.dataFiles) {
    out.push(`## ${f.fileName} (${f.kind}${f.period ? `, ${f.period}` : ""})`);
    out.push(`Summary (personal data masked): ${f.summary || "none"}`);
    if (f.preview) out.push("Preview (personal data masked):", f.preview);
  }

  out.push("", "WEBSITE");
  if (!s.website) out.push("No website was provided.");
  else out.push(`${s.website.url} (fetched ${s.website.fetchedAt.slice(0, 10)})`, s.website.text);

  return clip(out.join("\n"), budget);
}
