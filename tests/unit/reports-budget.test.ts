import { describe, expect, it } from "vitest";
import { activityCosts, budgetGaps, costLine, planBudget, type Activity } from "@/lib/reports/budget";

const facts = (over: Record<string, unknown> = {}) =>
  Object.entries({ currency: "EGP", budget: { amount: 50_000, currency: "EGP", period: "month" }, plan_period: "6_months", ...over }).map(([field, value]) => ({
    field,
    value,
    source: value === null ? "missing" : "client_provided",
  }));
const activity = (cost: number | null, unit: string | null = "EGP", origin: Activity["cost"]["origin"] = cost == null ? "unknown" : "assumption"): Activity => ({
  activity: "A",
  owner: "O",
  start_week: 1,
  end_week: 2,
  cost: { value: cost, unit, origin, note: null },
  kpi: "K",
  result: { value: 1, unit: null, origin: "target", note: null },
});
const EGP = (value: number) => ({ value, currency: "EGP" });

describe("the budget of a whole plan", () => {
  it("covers the plan's period, which for 90 days is three months", () => {
    expect(planBudget("go_to_market", facts())).toEqual(EGP(300_000));
    expect(planBudget("lead_gen_90", facts())).toEqual(EGP(150_000));
    expect(planBudget("lead_gen_90", facts({ plan_period: null }))).toEqual(EGP(150_000));
    expect(planBudget("paid_ads", facts({ plan_period: "1_month", budget: { amount: 120_000, currency: "EGP", period: "year" } }))).toEqual(EGP(10_000));
    expect(planBudget("paid_ads", facts({ plan_period: null, budget: { amount: 9_000, currency: "EGP", period: "total" } }))).toEqual(EGP(9_000));
  });
  it("is not guessed", () => {
    expect(planBudget("go_to_market", facts({ plan_period: null }))).toBeNull();
    expect(planBudget("go_to_market", facts({ budget: null }))).toBeNull();
    expect(planBudget("go_to_market", facts({ budget: { amount: 0, currency: "EGP", period: "month" } }))).toBeNull();
    expect(planBudget("go_to_market", facts({ budget: { amount: 5, currency: "USD", period: "month" } }))).toBeNull();
    for (const type of ["content_calendar", "custom", "sales_enablement"]) expect(planBudget(type, facts())).toBeNull();
  });
});

describe("the activities' costs", () => {
  it("adds what is known, and counts what is not", () => {
    expect(activityCosts([activity(0.1), activity(0.2), activity(null), activity(900, "EGP", "unknown"), activity(5, "USD"), activity(7, null)], "EGP")).toEqual({
      total: 7.3,
      currency: "EGP",
      unknown: 2,
      foreign: 1,
    });
  });
  it("without a budget takes the currency the activities name", () => {
    expect(activityCosts([activity(5, null), activity(6, "sar")])).toMatchObject({ total: 11, currency: "SAR", foreign: 0 });
    expect(activityCosts([activity(5, "clicks")])).toMatchObject({ total: 5, currency: null });
  });
  it("says it in one line for the quality check", () => {
    expect(costLine([activity(1500), activity(null)], EGP(2000))).toBe(
      "Known costs: 1,500 EGP over 1 of 2 activities. 1 have no known cost. Budget for the whole plan: 2,000 EGP.",
    );
    expect(costLine([activity(1500)], null)).toContain("no budget");
  });
});

describe("costs against the budget", () => {
  const gaps = (costs: (number | null)[], type = "lead_gen_90") => budgetGaps(type, costs.map((c) => activity(c)), EGP(1000));
  it("are sent back when they do not fit", () => {
    expect(gaps([600, 600]).join()).toContain("add up to 1,200 EGP, and the budget for the whole plan is 1,000 EGP");
    expect(gaps([500, 515])).toEqual([]);
    expect(gaps([1100, null])).toHaveLength(1);
  });
  it("are sent back when most of a marketing budget goes nowhere, unless a cost is unknown", () => {
    expect(gaps([500]).join()).toContain("where the rest of the budget goes");
    expect(gaps([500, null])).toEqual([]);
    expect(gaps([500], "sales_plan")).toEqual([]);
    expect(gaps([800])).toEqual([]);
  });
  it("must be in the budget's currency", () => {
    expect(budgetGaps("lead_gen_90", [activity(900), activity(9, "USD")], EGP(1000)).join()).toContain("not in EGP");
  });
  it("mean nothing without a budget or activities", () => {
    expect(budgetGaps("lead_gen_90", [activity(9e9)], null)).toEqual([]);
    expect(budgetGaps("lead_gen_90", [], EGP(1000))).toEqual([]);
  });
});
