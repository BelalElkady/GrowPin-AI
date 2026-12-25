import { describe, expect, it } from "vitest";
import { toDraft } from "@/lib/knowledge/drafts";
import { FIELDS, fieldByKey } from "@/lib/knowledge/fields";
import type { KnowledgeFact } from "@/lib/knowledge/queries";
import { accountsHref, missingRequired, nextStep, openStep, previousStep, SETUP_STEPS, setupHref, editedDraft, STEP_FIELDS, stepChanges, stepNumber, stepOfField } from "@/lib/projects/setup";
import { missingAgents, TEAM_GROUPS, TEAM_LEAD } from "@/lib/projects/team";
import { SPECIALIST_KEYS } from "@/lib/runs/validate";

const fact = (field: string, patch: Partial<KnowledgeFact> = {}): KnowledgeFact => ({
  field,
  value: "Food",
  source: "client_provided",
  sourceRef: null,
  contributorName: "",
  updatedAt: "2026-12-23T00:00:00Z",
  ...patch,
});
const row = (key: string, f?: KnowledgeFact, patch = {}) => ({ key, fact: f, draft: { ...toDraft(fieldByKey(key)!, f), ...patch } });

describe("setup steps", () => {
  it("asks for every profile field exactly once", () => {
    expect(SETUP_STEPS.flatMap((s) => STEP_FIELDS[s]).sort()).toEqual(FIELDS.map((f) => f.key).sort());
  });

  it("opens a step that was reached, and never one ahead", () => {
    expect(openStep("business", 3)).toBe("business");
    expect(openStep("team", 3)).toBe("goals");
    expect(openStep(undefined, 3)).toBe("goals");
    expect(openStep("nonsense", 8)).toBe("review");
    // A project that had reached Review when it was the seventh step.
    expect(openStep(undefined, 7)).toBe("brand");
    expect(openStep("review", 7)).toBe("brand");
    expect(openStep(["team"], 0)).toBe("basics");
  });

  it("knows its neighbours", () => {
    expect(stepNumber("basics")).toBe(1);
    expect(previousStep("basics")).toBeNull();
    expect(nextStep("basics")).toBe("business");
    expect(nextStep("team")).toBe("brand");
    expect(nextStep("brand")).toBe("review");
    expect(nextStep("review")).toBeNull();
    expect(stepOfField("currency")).toBe("goals");
  });

  it("returns to where a social sign-in began", () => {
    expect(setupHref("a", "c")).toBe("/app/a/projects/c/setup");
    expect(accountsHref("a", "c", "setup")).toBe("/app/a/projects/c/setup?step=accounts#client-accounts");
    expect(accountsHref("a", "c", "setup", "denied")).toBe("/app/a/projects/c/setup?step=accounts&account_error=denied#client-accounts");
    expect(accountsHref("a", "c", undefined, "denied")).toBe("/app/a/projects/c?tab=profile&account_error=denied#client-accounts");
    expect(accountsHref("a", "c", "calendar")).toBe("/app/a/projects/c?start=calendar");
    expect(accountsHref("a", "c", "calendar", "denied")).toBe("/app/a/projects/c?start=calendar&account_error=denied");
  });

  it("lists the required answers a step still needs", () => {
    expect(missingRequired([], "goals")).toEqual(["objectives", "currency"]);
    expect(missingRequired([fact("currency", { value: "EGP" })], "goals")).toEqual(["objectives"]);
    expect(missingRequired([])).toHaveLength(8);
  });
});

describe("stepChanges", () => {
  it("holds a required field back when it is empty or marked missing", () => {
    expect(stepChanges([row("industry")]).problems).toEqual({ industry: "required" });
    expect(stepChanges([row("industry", undefined, { source: "missing" })]).problems).toEqual({ industry: "required" });
    expect(stepChanges([row("industry", fact("industry"), { text: " " })]).problems).toEqual({ industry: "required" });
  });

  it("stores an optional field left empty as missing, once", () => {
    const missing = { field: "budget", value: null, source: "missing", sourceRef: null };
    expect(stepChanges([row("budget")]).changes).toEqual([missing]);
    expect(stepChanges([row("sub_industry", fact("sub_industry"), { text: "" })]).changes).toEqual([{ ...missing, field: "sub_industry" }]);
    expect(stepChanges([row("budget", fact("budget", { value: null, source: "missing" }))]).changes).toEqual([]);
  });

  it("writes only what changed, as given by the agency", () => {
    const cited = fact("industry", { source: "from_document", sourceRef: { document_id: "d" } });
    expect(stepChanges([row("industry", cited)]).changes).toEqual([]);
    expect(stepChanges([row("industry", cited, { text: "Retail" })]).changes).toEqual([
      { field: "industry", value: "Retail", source: "client_provided", sourceRef: null },
    ]);
  });

  it("keeps the source of a suggested answer until the person changes it", () => {
    const site = { text: "Retail", source: "from_website" as const, ref: "s1" };
    expect(stepChanges([row("industry", undefined, site)]).changes).toEqual([
      { field: "industry", value: "Retail", source: "from_website", sourceRef: { snapshot_id: "s1" } },
    ]);
    expect(stepChanges([row("business_model", undefined, { text: "b2b", source: "assumption" })]).changes).toEqual([
      { field: "business_model", value: "b2b", source: "assumption", sourceRef: null },
    ]);
    const changed = editedDraft({ ...row("industry", undefined, site).draft, text: "Wholesale" });
    expect(stepChanges([{ key: "industry", fact: undefined, draft: changed }]).changes).toEqual([
      { field: "industry", value: "Wholesale", source: "client_provided", sourceRef: null },
    ]);
    expect(editedDraft({ ...changed, source: "missing" }).source).toBe("missing");
  });

  it("names a value that cannot be saved", () => {
    expect(stepChanges([row("products", undefined, { text: "Box | cheap" })]).problems).toEqual({ products: "invalid" });
    expect(stepChanges([row("target", undefined, { amount: "10" })]).problems).toEqual({ target: "invalid" });
  });
});

describe("team", () => {
  const active = [...SPECIALIST_KEYS];

  it("places every specialist once", () => {
    expect([TEAM_LEAD, ...Object.values(TEAM_GROUPS).flat()].sort()).toEqual([...SPECIALIST_KEYS].sort());
  });

  it("names the agents a deliverable still needs", () => {
    const paid = { key: "paid_ads", coreAgents: ["paid_media", "creative"] };
    expect(missingAgents(paid, ["commercial", "creative"], active)).toEqual(["paid_media"]);
    expect(missingAgents(paid, null, active)).toEqual([]);
    expect(missingAgents(paid, ["commercial", "creative"], ["creative"])).toEqual([]);
    const calendar = { key: "content_calendar", coreAgents: ["content_social", "creative"] };
    expect(missingAgents(calendar, ["commercial", "content_social"], active)).toEqual([]);
  });
});
