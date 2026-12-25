import { describe, expect, it } from "vitest";
import { departmentOf, DEPARTMENTS, finalAuthor, HANDS_ON, MANAGERS, managerKey, reportParts, RETIRED, sectionAuthor } from "@/lib/runs/departments";
import { SPECIALIST_KEYS } from "@/lib/runs/validate";
import { fakeTransport } from "@/lib/ai/transport";
import { stepName } from "@/lib/runs/step-name";
import ar from "../../messages/ar.json";
import en from "../../messages/en.json";

describe("departments", () => {
  it("every specialist has a department, and only the consultant answers to the Director", () => {
    expect(SPECIALIST_KEYS.filter((a) => departmentOf(a) === "commercial")).toEqual(["commercial"]);
    expect(departmentOf("crm_automation")).toBe("sales");
    expect(departmentOf("sales_planner")).toBe("sales");
    expect(departmentOf("sales_enablement")).toBe("sales");
    expect(departmentOf("partnerships")).toBe("bizdev");
    expect(departmentOf("strategy")).toBe("marketing");
  });

  it("a retired agent keeps its department and its name, and is nobody's specialist", () => {
    for (const [agent, m] of Object.entries(RETIRED)) {
      expect(SPECIALIST_KEYS as readonly string[]).not.toContain(agent);
      expect(Object.values(DEPARTMENTS).flat()).not.toContain(agent);
      expect(HANDS_ON).toContain(m);
      // Older reports carry the manager's title.
      for (const l of [en, ar]) expect((l.runs.agents as Record<string, string>)[agent]).toContain((l.runs.agents as Record<string, string>)[managerKey(m)]);
    }
  });

  it("every specialist has a name and a line about it in both languages", () => {
    for (const m of [en, ar])
      for (const k of SPECIALIST_KEYS) {
        expect((m.runs.agents as Record<string, string>)[k], k).toBeTruthy();
        expect((m.projects.team.about as Record<string, string>)[k], k).toBeTruthy();
      }
  });

  it("every role that writes has a name in both languages", () => {
    for (const m of [en, ar])
      for (const m2 of MANAGERS) expect(m.projects.team.managerAbout[m2]).toBeTruthy();
    for (const m of [en, ar])
      for (const k of [...MANAGERS.map(managerKey), "commercial_director"]) expect((m.runs.agents as Record<string, string>)[k], k).toBeTruthy();
  });

  it("the only manager writes the final report, otherwise the Commercial Director", () => {
    expect(finalAuthor(["sales"])).toBe("sales_manager");
    expect(finalAuthor(["marketing", "sales"])).toBe("commercial_director");
    expect(finalAuthor([])).toBe("commercial_director");
    expect(finalAuthor(undefined)).toBe("marketing_manager");
  });

  it("a report shows the departments' parts, then the specialists' work, and nothing else", () => {
    const s = (stepKey: string, status = "completed", narrative: string | null = "N") => ({ stepKey, status, narrative });
    const parts = reportParts([s("plan"), s("brief:sales"), s("spec:seo"), s("spec:cro", "failed"), s("combine:marketing"), s("combine:other"), s("spec:creative", "completed", null), s("consolidate")]);
    expect(parts.map((p) => p.agent)).toEqual(["marketing_manager", "seo"]);
    expect(sectionAuthor("consolidate")).toBeNull();
  });
});

describe("stepName", () => {
  const name = (key: string, o: Parameters<typeof stepName>[1]) => stepName(key, o);
  it("names who does each step", () => {
    const two = { flow: 2, managers: ["marketing", "sales"] };
    expect(name("plan", two)).toEqual({ step: "direction", who: "commercial_director" });
    expect(name("brief:sales", two)).toEqual({ step: "brief", who: "sales_manager" });
    expect(name("combine:sales", two)).toEqual({ step: "combine", who: "sales_manager" });
    expect(name("consolidate", two)).toEqual({ step: "final", who: "commercial_director" });
    expect(name("consolidate_r1", { flow: 2, managers: ["sales"] })).toEqual({ step: "revision", who: "sales_manager" });
    expect(name("spec:seo", two)).toEqual({ who: "seo" });
    expect(name("qa", two)).toEqual({ step: "qa" });
    expect(name("check:account", two)).toEqual({ step: "accountCheck" });
    expect(name("check:instagram", two)).toEqual({ step: "accountCheck", platform: "instagram" });
    expect(name("cal:3", two)).toEqual({ step: "calendarBatch", n: "3" });
  });
  it("a run from before managers, and a calendar, belong to marketing", () => {
    expect(name("plan", { flow: 1 })).toEqual({ step: "plan", who: "marketing_manager" });
    expect(name("consolidate", { flow: 1 })).toEqual({ step: "final", who: "marketing_manager" });
  });
  it("has a sentence for every step in both languages", () => {
    for (const m of [en, ar])
      for (const k of ["direction", "plan", "brief", "combine", "final", "revision", "qa", "qa_r1", "calendar", "calendarBatch", "accountCheck"])
        expect((m.runs.detail.steps as Record<string, string>)[k], k).toBeTruthy();
  });
});

describe("the fake AI", () => {
  const ask = async (content: string) => {
    const r = await fakeTransport({ response_format: { json_schema: { name: "growpin_planner" } }, messages: [{ content }] }, { apiKey: "", signal: new AbortController().signal });
    return JSON.parse((r.json as { choices: { message: { content: string } }[] }).choices[0].message.content) as { steps: { agent: string }[] };
  };
  it("directs departments when it is asked as the Commercial Director, and specialists otherwise", async () => {
    expect((await ask("AVAILABLE AGENTS\nmarketing, commercial\n\nDEPARTMENTS (x)\n- marketing")).steps.map((s) => s.agent)).toEqual(["marketing", "commercial"]);
    expect((await ask("AVAILABLE AGENTS\nstrategy, seo\n")).steps.map((s) => s.agent)).toContain("strategy");
  });
});
