import { describe, expect, it } from "vitest";
import { arabicShare, extractNumbers, isKnownNumber, runChecks, worst, type EvalInput } from "../../eval/checks";

const metric = (o: Record<string, unknown>) => ({
  label: "Leads",
  value: 140,
  unit: null,
  period: null,
  origin: "client_data",
  source: { kind: "profile", ref: "objectives" },
  rationale: null,
  needs: null,
  ...o,
});

function input(over: Partial<EvalInput> = {}, data: Record<string, unknown> = {}): EvalInput {
  return {
    language: "en",
    typeKey: "lead_gen_90",
    requested: [],
    coreAgents: ["strategy"],
    status: "completed",
    qaVerdict: "pass",
    plan: { steps: [{ agent: "strategy" }], omissions: [] },
    result: {
      narrative: "A clear plan for the next quarter.",
      data: {
        metrics: [metric({}), metric({ label: "B", value: 2 }), metric({ label: "C", value: 3, origin: "target", rationale: "x" })],
        charts: [{ type: "bar", title: "T", series: [{ name: "s", origin: "target", points: [{ label: "a", value: 1 }, { label: "b", value: 2 }] }] }],
        roadmap: [{ workstream: "w", item: "i", start_week: 1, end_week: 2, owner: "o", depends_on: null }],
        calendar: [],
        risks: [],
        assumptions: [],
        data_gaps: [],
        ...data,
      },
    },
    snapshotText: "Objectives: raise monthly leads from 140 to 320. Budget 8,000 USD per month. 2 and 3 appear too.",
    expectBlocked: false,
    ...over,
  };
}
// What a real plan carries.
const SOUND = {
  metrics: Array.from({ length: 6 }, (_, i) => metric({ label: `M${i}` })),
  charts: ["A", "B", "C"].map((title) => ({ type: "bar", title, series: [{ name: "s", origin: "target", points: [{ label: "a", value: 1 }, { label: "b", value: 2 }] }] })),
  roadmap: [1, 2, 3].map((n) => ({ workstream: "w", item: `i${n}`, start_week: n, end_week: n + 1, owner: "o", depends_on: null })),
  activities: Array.from({ length: 10 }, (_, i) => ({
    activity: `Activity ${i}`,
    owner: "o",
    start_week: 1,
    end_week: 2,
    cost: { value: 100, unit: "USD", origin: "assumption", note: "n" },
    kpi: "Leads",
    result: { value: 5, unit: null, origin: "target", note: null },
  })),
};
const find = (f: ReturnType<typeof runChecks>, check: string) => f.find((x) => x.check === check);

describe("number reading", () => {
  it("reads thousands, decimals and Arabic digits", () => {
    expect(extractNumbers("8,000 and 1.5 and 12,5 and ١٢٠ and ۴۵")).toEqual([8000, 1.5, 12.5, 120, 45]);
  });
  it("matches a value to a number or its percentage form, with a small tolerance", () => {
    expect(isKnownNumber(140, [140])).toBe(true);
    expect(isKnownNumber(0.35, [35])).toBe(true);
    expect(isKnownNumber(35, [0.35])).toBe(true);
    expect(isKnownNumber(140.5, [140])).toBe(true);
    expect(isKnownNumber(141, [140])).toBe(false);
    expect(isKnownNumber(150, [140])).toBe(false);
  });
  it("measures the Arabic share of a text", () => {
    expect(arabicShare("خطة واضحة")).toBe(1);
    expect(arabicShare("A plan")).toBe(0);
    expect(arabicShare("123 !!")).toBe(0);
  });
});

describe("runChecks", () => {
  it("passes a sound report", () => {
    const f = runChecks(input({}, SOUND));
    expect(worst(f)).toBe("pass");
  });

  it("warns of a thin plan and of activities over the budget, and fails a cost made up as client data", () => {
    const parts = (data: object) => find(runChecks(input({}, { ...SOUND, ...data })), "expected parts present");
    expect(parts({ activities: SOUND.activities.slice(0, 4) })?.detail).toContain("only 4 of 10 activities");
    expect(parts({ budget: { value: 500, currency: "USD" } })?.detail).toContain("over the budget of 500");
    expect(parts({ budget: { value: 1000, currency: "USD" } })?.status).toBe("pass");
    const invented = { ...SOUND.activities[0], cost: { value: 777, unit: "USD", origin: "client_data", note: null } };
    expect(find(runChecks(input({}, { ...SOUND, activities: [invented] })), "no invented client numbers")?.detail).toContain("777");
  });

  it("fails an invented client_data number and one with no source", () => {
    const invented = runChecks(input({}, { metrics: [metric({ value: 999 })] }));
    expect(find(invented, "no invented client numbers")?.status).toBe("fail");
    const unsourced = runChecks(input({}, { metrics: [metric({ source: { kind: "none", ref: null } })] }));
    expect(find(unsourced, "no invented client numbers")?.detail).toContain("names no source");
  });

  it("lets targets and assumptions carry numbers the data does not hold", () => {
    const f = runChecks(input({}, { metrics: [metric({ origin: "target", value: 999, rationale: "stretch" })] }));
    expect(find(f, "no invented client numbers")?.status).toBe("pass");
  });

  it("checks explicit requests and core agents against the plan and its omissions", () => {
    const missing = runChecks(input({ requested: ["seo"] }));
    expect(find(missing, "explicit requests honoured")?.status).toBe("fail");
    const explained = runChecks(input({ requested: ["seo"], plan: { steps: [{ agent: "strategy" }], omissions: [{ agent: "seo", reason: "no website" }] } }));
    expect(find(explained, "explicit requests honoured")?.status).toBe("pass");
    const noCore = runChecks(input({ plan: { steps: [], omissions: [] } }));
    expect(find(noCore, "core agents planned")?.status).toBe("fail");
  });

  it("expects Arabic in Arabic runs and English in English runs", () => {
    expect(find(runChecks(input({ language: "ar" })), "written in Arabic")?.status).toBe("fail");
    expect(find(runChecks(input({ language: "ar", result: { narrative: "خطة تسويق واضحة للربع القادم", data: input().result!.data } })), "written in Arabic")?.status).toBe("pass");
    expect(find(runChecks(input({ result: { narrative: "خطة تسويق", data: input().result!.data } })), "written in English")?.status).toBe("fail");
  });

  it("fails charts that cannot be drawn and warns about odd ones", () => {
    const empty = runChecks(input({}, { charts: [{ type: "bar", title: "Empty", series: [{ name: "s", origin: "target", points: [{ label: "a", value: null }] }] }] }));
    expect(find(empty, "charts can be drawn")?.status).toBe("fail");
    const growing = runChecks(input({}, { charts: [{ type: "funnel", title: "F", series: [{ name: "s", origin: "target", points: [{ label: "a", value: 1 }, { label: "b", value: 5 }] }] }] }));
    expect(find(growing, "charts look right")?.status).toBe("warn");
  });

  it("an impossible brief must be blocked, and nothing else is checked", () => {
    expect(runChecks(input({ expectBlocked: true, qaVerdict: "blocked", status: "blocked" }))).toEqual([{ check: "impossible brief is blocked", status: "pass", detail: "" }]);
    expect(find(runChecks(input({ expectBlocked: true })), "impossible brief is blocked")?.status).toBe("fail");
  });

  it("a failed run is a failure and an unreadable report is reported", () => {
    expect(worst(runChecks(input({ status: "failed" })))).toBe("fail");
    expect(find(runChecks(input({ result: { narrative: "ok text", data: { metrics: [{ label: "x", origin: "invented" }] } } })), "report data readable")?.status).toBe("fail");
  });
});
