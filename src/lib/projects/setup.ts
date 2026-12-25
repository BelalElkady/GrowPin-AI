// The guided setup of a new project: its steps, what each one asks, and where a person may go.
import { clientTabHref } from "@/lib/clients/tabs";
import { type Draft, type FactChange, isChanged, toChange } from "@/lib/knowledge/drafts";
import { fieldByKey } from "@/lib/knowledge/fields";
import { computeGaps, type FactRow } from "@/lib/knowledge/gaps";
import type { KnowledgeFact } from "@/lib/knowledge/queries";
import type { AccountOrigin } from "@/lib/meta/origin";

export const SETUP_STEPS = ["basics", "business", "goals", "sources", "accounts", "team", "brand", "review"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

// The profile fields each step asks for, in the order shown.
export const STEP_FIELDS: Record<SetupStep, readonly string[]> = {
  basics: ["country"],
  business: ["company", "industry", "business_model", "products", "ideal_customers", "sub_industry", "competitors", "sales_cycle", "sales_process"],
  goals: ["currency", "objectives", "target", "budget", "plan_period"],
  sources: [],
  accounts: ["channels", "social_profiles"],
  team: [],
  brand: [],
  review: [],
};

// Counted from 1, as the database counts them.
export const stepNumber = (step: SetupStep): number => SETUP_STEPS.indexOf(step) + 1;

export const isSetupStep = (v: unknown): v is SetupStep => SETUP_STEPS.includes(v as SetupStep);

// The step to show: the one asked for when it is open, otherwise the furthest open one.
export function openStep(raw: string | string[] | undefined, furthest: number): SetupStep {
  const last = SETUP_STEPS[Math.min(Math.max(furthest, 1), SETUP_STEPS.length) - 1];
  return isSetupStep(raw) && stepNumber(raw) <= furthest ? raw : last;
}

export const nextStep = (step: SetupStep): SetupStep | null => SETUP_STEPS[stepNumber(step)] ?? null;
export const previousStep = (step: SetupStep): SetupStep | null => SETUP_STEPS[stepNumber(step) - 2] ?? null;

// Without the locale, which next-intl's Link and router add.
export function setupHref(agencyId: string, clientId: string, step?: SetupStep): string {
  return `/app/${agencyId}/projects/${clientId}/setup${step ? `?step=${step}` : ""}`;
}

// Where a person goes back to after signing in to a social account.
export function accountsHref(agencyId: string, clientId: string, from: AccountOrigin | undefined, error?: string): string {
  // The start window opens by itself again, on the calendar being asked for.
  if (from === "calendar") return `${clientTabHref(agencyId, clientId, "overview")}?start=calendar${error ? `&account_error=${error}` : ""}`;
  const base = from === "setup" ? setupHref(agencyId, clientId, "accounts") : clientTabHref(agencyId, clientId, "profile");
  return `${base}${error ? `&account_error=${error}` : ""}#client-accounts`;
}

// The required fields of a step (or of every step) that have no usable answer.
export function missingRequired(facts: FactRow[], step?: SetupStep): string[] {
  const gaps = computeGaps(facts)
    .filter((g) => g.reason !== "outdated")
    .map((g) => g.key);
  return step ? gaps.filter((k) => STEP_FIELDS[step].includes(k)) : gaps;
}

export const stepOfField = (key: string): SetupStep => SETUP_STEPS.find((s) => STEP_FIELDS[s].includes(key)) ?? "basics";

export type StepProblem = "required" | "invalid";

export const isBlank = (d: Draft) => d.text.trim() === "" && d.amount.trim() === "";

// A draft the person has changed is their own answer, whatever it started from.
export const editedDraft = (d: Draft): Draft => (d.source === "missing" ? d : { ...d, source: "client_provided", ref: "" });

// What saving a step writes. An optional field left empty is stored as missing, so the team knows it
// is unknown; a required one left empty holds the step back.
export function stepChanges(
  rows: { key: string; fact: KnowledgeFact | undefined; draft: Draft }[],
): { changes: FactChange[]; problems: Record<string, StepProblem> } {
  const changes: FactChange[] = [];
  const problems: Record<string, StepProblem> = {};
  for (const { key, fact, draft } of rows) {
    const field = fieldByKey(key)!;
    if (draft.source === "missing" || isBlank(draft)) {
      if (field.required) problems[key] = "required";
      else if (fact?.source !== "missing") changes.push({ field: key, value: null, source: "missing", sourceRef: null });
      continue;
    }
    if (!isChanged(field, fact, draft)) continue;
    // An answer suggested from the website and left as it was keeps saying where it came from.
    // Anything else was typed here by the agency, whatever an earlier value was taken from.
    const suggested = !fact && (draft.source === "from_website" || draft.source === "assumption");
    const change = suggested ? toChange(field, draft, [draft.ref]) : toChange(field, editedDraft(draft), []);
    if (change) changes.push(change);
    else problems[key] = "invalid";
  }
  return { changes, problems };
}
