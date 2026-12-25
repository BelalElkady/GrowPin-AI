import { describe, expect, it } from "vitest";
import { toDraft } from "@/lib/knowledge/drafts";
import { fieldByKey } from "@/lib/knowledge/fields";
import type { KnowledgeFact } from "@/lib/knowledge/queries";
import { inputAnswers, inputsToAsk, linkAnswers } from "@/lib/runs/inputs";

const fact = (field: string, value: unknown, source: KnowledgeFact["source"] = value === null ? "missing" : "client_provided") =>
  ({ field, value, source, sourceRef: null }) as KnowledgeFact;
const SALES = ["plan_period", "target", "budget", "currency", "sales_cycle"];
const rows = (facts: KnowledgeFact[]) => inputsToAsk(SALES, facts).map((r) => ({ ...r, draft: toDraft(fieldByKey(r.key)!, r.fact) }));
const edit = (all: ReturnType<typeof rows>, key: string, patch: object) => all.map((r) => (r.key === key ? { ...r, draft: { ...r.draft, ...patch } } : r));

describe("the questions before a run", () => {
  it("are only those the profile has no answer to", () => {
    const facts = [fact("currency", "EGP"), fact("budget", { amount: 5, currency: "EGP", period: "month" }), fact("target", null), fact("industry", "Health")];
    expect(inputsToAsk(SALES, facts).map((r) => r.key)).toEqual(["plan_period", "target", "sales_cycle"]);
    expect(inputsToAsk([], facts)).toEqual([]);
    expect(inputsToAsk(["from_a_newer_version"], [])).toEqual([]);
  });

  it("are each answered, or said to be unknown, before it starts", () => {
    let r = rows([fact("currency", "EGP")]);
    expect(inputAnswers(r)).toEqual({ changes: [], problems: { plan_period: "required", target: "required", budget: "required", sales_cycle: "required" } });
    r = edit(r, "plan_period", { text: "3_months" });
    r = edit(r, "target", { source: "missing" });
    r = edit(r, "budget", { source: "missing" });
    r = edit(r, "sales_cycle", { text: "3 weeks" });
    expect(inputAnswers(r)).toEqual({
      changes: [
        { field: "plan_period", value: "3_months", source: "client_provided", sourceRef: null },
        { field: "target", value: null, source: "missing", sourceRef: null },
        { field: "budget", value: null, source: "missing", sourceRef: null },
        { field: "sales_cycle", value: "3 weeks", source: "client_provided", sourceRef: null },
      ],
      problems: {},
    });
  });

  it("what the setup already marked as unknown can be left as it is, or answered now", () => {
    const known = [fact("currency", "EGP"), fact("plan_period", "3_months"), fact("sales_cycle", "3 weeks"), fact("budget", { amount: 5, currency: "EGP", period: "month" }), fact("target", null)];
    expect(inputAnswers(rows(known))).toEqual({ changes: [], problems: {} });
    const answered = edit(rows(known), "target", { source: "client_provided", text: "leads", amount: "40" });
    expect(inputAnswers(answered).changes).toEqual([{ field: "target", value: { measure: "leads", amount: 40, period: "month" }, source: "client_provided", sourceRef: null }]);
    expect(inputAnswers(edit(rows(known), "target", { source: "client_provided" })).problems).toEqual({ target: "required" });
    expect(inputAnswers(edit(rows(known), "target", { source: "client_provided", amount: "40" })).problems).toEqual({ target: "invalid" });
  });

  it("the currency is always chosen: a project from before the setup may have none", () => {
    const r = inputsToAsk(["currency"], [fact("currency", null)]);
    expect(r).toEqual([{ key: "currency", fact: undefined }]);
    expect(inputAnswers(r.map((x) => ({ ...x, draft: toDraft(fieldByKey("currency")!, x.fact) }))).problems).toEqual({ currency: "required" });
  });
});

describe("linkAnswers", () => {
  const field = fieldByKey("social_profiles")!;
  const saved = { field: "social_profiles", value: ["https://instagram.com/nile"], source: "client_provided", sourceRef: null } as unknown as KnowledgeFact;
  const typed = (text: string, fact?: KnowledgeFact) => linkAnswers(fact, { ...toDraft(field, fact), source: "client_provided", text });

  it("saves what was typed, and nothing when it was left alone", () => {
    expect(typed("instagram.com/nile").changes[0].value).toEqual(["https://instagram.com/nile"]);
    expect(typed("")).toEqual({ changes: [], problems: {} });
    expect(typed("https://instagram.com/nile", saved)).toEqual({ changes: [], problems: {} });
  });

  it("refuses an address that is not one, and marks emptied links as missing", () => {
    expect(typed("http://").problems).toEqual({ social_profiles: "invalid" });
    expect(typed("", saved).changes).toEqual([{ field: "social_profiles", value: null, source: "missing", sourceRef: null }]);
  });
});
