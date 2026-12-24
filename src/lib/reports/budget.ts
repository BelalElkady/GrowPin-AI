import type { ReportData } from "./model";

// The money of a plan: what the project may spend over the whole plan, and what its activities add up
// to. Added up here, never by a model.

export type PlanBudget = { value: number; currency: string };
export type Activity = ReportData["activities"][number];
export type ActivityFigure = Activity["cost"];

const PLAN_MONTHS: Record<string, number> = { "1_month": 1, "3_months": 3, "6_months": 6, "12_months": 12 };
const MONEY_MONTHS: Record<string, number> = { month: 1, quarter: 3, year: 12 };
// Kits and calendars are not plans with a budget of their own; a custom request says its own.
const BUDGETED = new Set(["lead_gen_90", "go_to_market", "paid_ads", "sales_plan", "business_development"]);
// The budget is a marketing budget: only these exist to spend it, so only here is too little a mistake.
const SPENDS_IT = new Set(["lead_gen_90", "paid_ads"]);
const OVER = 1.02;
const UNDER = 0.8;

type Fact = { field: string; value: unknown; source: string };

/** The budget for the whole plan period, or null when the profile does not settle it. */
export function planBudget(typeKey: string, facts: Fact[]): PlanBudget | null {
  if (!BUDGETED.has(typeKey)) return null;
  const get = (field: string) => facts.find((f) => f.field === field && f.source !== "missing")?.value;
  const b = get("budget") as { amount?: unknown; currency?: unknown; period?: unknown } | null | undefined;
  if (!b || typeof b.amount !== "number" || !(b.amount > 0) || typeof b.currency !== "string") return null;
  // Agents are asked for the project's currency; a budget in another one cannot be compared with it.
  const project = get("currency");
  if (typeof project === "string" && project !== b.currency) return null;
  if (b.period === "total") return { value: b.amount, currency: b.currency };
  const every = MONEY_MONTHS[String(b.period)];
  const months = typeKey === "lead_gen_90" ? 3 : PLAN_MONTHS[String(get("plan_period"))];
  if (!every || !months) return null;
  return { value: Math.round((b.amount * months * 100) / every) / 100, currency: b.currency };
}

/** What a reader may rely on: a figure nobody could support has no value. */
export const knownValue = (f: ActivityFigure): number | null => (f.origin === "unknown" ? null : f.value);

const currencyOf = (f: ActivityFigure): string | null => {
  const unit = f.unit?.trim().toUpperCase() ?? "";
  return /^[A-Z]{3}$/.test(unit) ? unit : null;
};

export type ActivityCosts = {
  total: number;
  currency: string | null;
  /** Activities whose cost nobody could give. */
  unknown: number;
  /** Costs in another currency: left out of the total. */
  foreign: number;
};

/** The activities' costs added up, in `currency` or else in the first one they name. */
export function activityCosts(activities: Activity[], currency: string | null = null): ActivityCosts {
  const main = currency ?? activities.map((a) => currencyOf(a.cost)).find((c) => c !== null) ?? null;
  const out: ActivityCosts = { total: 0, currency: main, unknown: 0, foreign: 0 };
  for (const { cost } of activities) {
    const value = knownValue(cost);
    const own = currencyOf(cost);
    if (value == null) out.unknown += 1;
    else if (own && main && own !== main) out.foreign += 1;
    else out.total += value;
  }
  out.total = Math.round(out.total * 100) / 100;
  return out;
}

const amount = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

/** What is wrong between the activities' costs and the budget, said so the writer can fix it. */
export function budgetGaps(typeKey: string, activities: Activity[], budget: PlanBudget | null): string[] {
  if (!budget || !activities.length) return [];
  const c = activityCosts(activities, budget.currency);
  const out: string[] = [];
  if (c.foreign) out.push(`${c.foreign} activity costs are not in ${budget.currency}: give every cost in ${budget.currency}`);
  const sum = `the activity costs add up to ${amount(c.total)} ${budget.currency}, and the budget for the whole plan is ${amount(budget.value)} ${budget.currency}`;
  if (c.total > budget.value * OVER) out.push(`${sum}: bring the costs within the budget`);
  else if (SPENDS_IT.has(typeKey) && !c.unknown && !c.foreign && c.total < budget.value * UNDER)
    out.push(`${sum}: show where the rest of the budget goes, or say in the narrative why it is held back`);
  return out;
}

/** The same sum, for the quality check to read instead of adding up by itself. */
export function costLine(activities: Activity[], budget: PlanBudget | null): string {
  const c = activityCosts(activities, budget?.currency ?? null);
  return [
    `Known costs: ${amount(c.total)}${c.currency ? ` ${c.currency}` : ""} over ${activities.length - c.unknown - c.foreign} of ${activities.length} activities.`,
    c.unknown ? `${c.unknown} have no known cost.` : "",
    c.foreign ? `${c.foreign} are in another currency and are not added.` : "",
    budget ? `Budget for the whole plan: ${amount(budget.value)} ${budget.currency}.` : "The profile gives no budget for the whole plan.",
  ]
    .filter(Boolean)
    .join(" ");
}
