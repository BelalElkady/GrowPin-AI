import { describe, expect, it } from "vitest";
import type { ModelRequest } from "@/lib/ai/openrouter";
import { cannedOutput } from "@/lib/ai/schemas";
import { departmentOf, MANAGERS } from "@/lib/runs/departments";
import { PLAYBOOKS, playbookOf } from "@/lib/runs/playbook";
import { buildSnapshot } from "@/worker/core/context";
import { playbookAgents, playbookBrief, playbookCheck, playbookPart, playbookReport, playbookRoute } from "@/worker/core/playbooks";
import { advanceRun } from "@/worker/core/run";
import { executeStep } from "@/worker/core/step";
import type { Deps, RunRow, StepSpec } from "@/worker/core/types";
import { createFakeStore, EMPTY_KNOWLEDGE, makeRun, okJson, scriptedModel, SPECIALISTS } from "./worker-fake-store";

const CORE = ["strategy", "commercial", "sales_planner"];

describe("which playbook a project follows", () => {
  it.each([["b2b", "b2b"], ["b2c", "b2c"], ["d2c", "b2c"], ["marketplace", "hybrid"], ["hybrid", "hybrid"]])("%s follows %s", (model, key) => {
    expect(playbookOf("go_to_market", model)).toBe(key);
  });

  it("has none for another deliverable, or when the project has not said how it sells", () => {
    expect(playbookOf("sales_plan", "b2b")).toBeNull();
    for (const v of [null, undefined, "", "other", ["b2b"]]) expect(playbookOf("go_to_market", v)).toBeNull();
  });
});

describe("the playbooks", () => {
  const everything = (key: (typeof PLAYBOOKS)[number]) =>
    [playbookRoute(key), playbookReport(key), playbookCheck(key), ...MANAGERS.map((m) => playbookBrief(key, m)), ...[...SPECIALISTS, ...MANAGERS].map((a) => playbookPart(key, a))].join("\n");

  it.each(PLAYBOOKS)("%s has a part for every core and added specialist and every manager", (key) => {
    for (const a of [...CORE, ...playbookAgents(key), ...MANAGERS]) expect(playbookPart(key, a), a).toContain("YOUR PART");
    expect(playbookAgents(key).filter((a) => CORE.includes(a))).toEqual([]);
  });

  it.each(PLAYBOOKS)("%s belongs to no agency", (key) => {
    expect(everything(key)).not.toMatch(/hassan|growpin|notion|aseel|scat|unitart|retainer|discovery call|عايز/i);
  });

  it("hybrid gives both tracks and what joins them", () => {
    const text = playbookPart("hybrid", "crm_automation");
    for (const x of ["two pipelines", "Sales accepted", "Hot, 70 and over"]) expect(text).toContain(x);
    expect(playbookPart("b2b", "crm_automation")).not.toContain("Hot, 70 and over");
    expect(playbookPart("b2c", "crm_automation")).not.toContain("Sales accepted");
  });

  it("says nothing without a playbook, or to a role it does not name", () => {
    expect([playbookRoute(null), playbookBrief(null, "sales"), playbookPart(null, "strategy"), playbookReport(null), playbookCheck(null)].join("")).toBe("");
    expect(playbookAgents(null)).toEqual([]);
    expect(playbookPart("b2c", "b2b_sales")).toBe("");
  });
});

const agentOf = (r: ModelRequest) => /^PROMPT-([a-z0-9_]+)/.exec(r.system)?.[1] ?? "?";
const planOf = (agents: string[]) => okJson({ ...(cannedOutput("planner") as object), questions: [], steps: agents.map((agent) => ({ agent, task: `Do ${agent}`, depends_on: [], rationale: "r" })) });

// A model that brings in every department and every agent it is offered.
function harness(model: string | null, run: Partial<RunRow> = {}) {
  const facts = model ? [{ field: "business_model", value: model, source: "client_provided" }] : [];
  const f = createFakeStore({ runs: [makeRun({ flow: 2, type_key: "go_to_market", ...run })], knowledge: { ...EMPTY_KNOWLEDGE, facts } });
  const ai = scriptedModel((req) => {
    const a = agentOf(req);
    if (a === "qa_reviewer") return okJson({ ...(cannedOutput("qa") as object), verdict: "pass", issues: [] });
    if (/^(director_plan|commercial_route|sales_brief|bizdev_brief)$/.test(a)) {
      const offered = (req.user as string).split("AVAILABLE AGENTS\n")[1].split("\n")[0];
      return planOf(offered === "none" ? [] : offered.split(", "));
    }
    return okJson({ ...(cannedOutput(/consolidate|combine|signoff/.test(a) ? "consolidator" : "specialist") as object), narrative: `NARR-${a}` });
  });
  const deps: Deps = {
    store: f.store,
    callModel: ai.fn,
    runner: { runSpecialists: async (specs: StepSpec[]) => Promise.all(specs.map((s) => executeStep(deps, s))) },
    waitForAnswers: async () => "pending",
  };
  return {
    go: () => advanceRun(deps, "run-1"),
    run: () => f.runs.get("run-1")!,
    asked: (a: string) => ai.requests.filter((r) => agentOf(r) === a).map((r) => r.user as string)[0],
    all: () => ai.requests.map((r) => r.user as string).join("\n"),
    worked: () => [...f.steps.values()].filter((s) => s.step_key.startsWith("spec:")).map((s) => s.agent_key).sort(),
  };
}

describe("a go-to-market run", () => {
  it.each([
    ["b2b", ["b2b_sales", "crm_automation"]],
    ["d2c", ["cro", "seo"]],
    ["hybrid", ["b2b_sales", "crm_automation", "cro", "seo"]],
  ])("a %s project brings in its playbook's specialists", async (model, added) => {
    const h = harness(model);
    expect(await h.go()).toEqual({ state: "done" });
    expect(h.run().status).toBe("completed");
    expect(h.worked()).toEqual([...CORE, "paid_media", "content_social", ...added].sort());
  });

  it("gives each step its own part, the writer the sections and the check the same list", async () => {
    const h = harness("b2b");
    await h.go();
    expect(h.run().context_snapshot).toMatchObject({ playbook: "b2b" });
    expect(h.asked("commercial_route")).toContain("WHAT IT COVERS");
    expect(h.asked("sales_brief")).toContain("YOUR DEPARTMENT'S PART");
    expect(h.asked("b2b_sales")).toContain("named-account programme");
    expect(h.asked("strategy")).not.toContain("named-account programme");
    expect(h.asked("sales_combine")).toContain("The sales playbook");
    expect(h.asked("commercial_signoff")).toContain("REPORT SECTIONS");
    expect(h.asked("qa_reviewer")).toContain("- Demand generation and outreach");
  });

  it("works with a team that lacks the playbook's specialists", async () => {
    const h = harness("b2b", { team: CORE });
    expect(await h.go()).toEqual({ state: "done" });
    expect(h.worked()).toEqual([...CORE].sort());
  });

  it("keeps the playbook it started with", async () => {
    const snapshot = buildSnapshot({ ...EMPTY_KNOWLEDGE, facts: [{ field: "business_model", value: "b2c", source: "client_provided" }] }, "", "go_to_market", []);
    const h = harness("b2b", { context_snapshot: snapshot as unknown as RunRow["context_snapshot"] });
    await h.go();
    expect(h.asked("commercial_signoff")).toContain("B2C: the client sells to consumers");
  });

  it("one started before playbooks, or without a business model, runs as it did", async () => {
    const { playbook, ...old } = buildSnapshot({ ...EMPTY_KNOWLEDGE, facts: [{ field: "business_model", value: "b2b", source: "client_provided" }] }, "", "go_to_market", []);
    expect(playbook).toBe("b2b");
    for (const h of [harness(null), harness("b2b", { context_snapshot: old as unknown as RunRow["context_snapshot"] })]) {
      expect(await h.go()).toEqual({ state: "done" });
      expect(h.all()).not.toContain("PLAYBOOK");
      expect(h.worked()).toEqual([...CORE, "content_social", "paid_media"].sort());
    }
  });

  it("other deliverables have no playbook", async () => {
    const h = harness("b2b", { type_key: "sales_plan" });
    await h.go();
    expect(h.run().status).toBe("completed");
    expect(h.all()).not.toContain("PLAYBOOK");
  });
});

it("every specialist a playbook adds belongs to a department that is led", () => {
  for (const key of PLAYBOOKS) for (const a of playbookAgents(key)) expect(MANAGERS).toContain(departmentOf(a));
});
