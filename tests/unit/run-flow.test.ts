import { describe, expect, it } from "vitest";
import { ancestorsOf, buildFlow, canRerunFrom, defaultNode, NODE_W, unfinishedBefore } from "@/lib/runs/flow";

const plan = {
  steps: [
    { agent: "strategy", depends_on: [] },
    { agent: "paid_media", depends_on: ["strategy"] },
    { agent: "crm_automation", depends_on: ["strategy"] },
    { agent: "commercial", depends_on: ["paid_media", "crm_automation"] },
  ],
};
const done = (...keys: string[]) => keys.map((stepKey) => ({ stepKey, status: "completed" }));
const col = (f: ReturnType<typeof buildFlow>, key: string) => f.nodes.find((n) => n.key === key)!.col;

describe("buildFlow", () => {
  it("before a plan exists there is only the plan box", () => {
    const f = buildFlow(null, [{ stepKey: "plan", status: "running" }]);
    expect(f.nodes.map((n) => n.key)).toEqual(["plan"]);
    expect(f.edges).toEqual([]);
    expect(f.nodes[0].status).toBe("running");
  });

  it("puts each specialist in the column its dependencies need, then consolidation and QA", () => {
    const f = buildFlow(plan, done("plan", "spec:strategy"));
    expect(col(f, "plan")).toBe(0);
    expect(col(f, "spec:strategy")).toBe(1);
    expect(col(f, "spec:paid_media")).toBe(2);
    expect(col(f, "spec:crm_automation")).toBe(2);
    expect(col(f, "spec:commercial")).toBe(3);
    expect(col(f, "consolidate")).toBe(4);
    expect(col(f, "qa")).toBe(5);
  });

  it("shows boxes for steps that have not started as pending", () => {
    const f = buildFlow(plan, done("plan"));
    expect(f.nodes.find((n) => n.key === "spec:commercial")!.status).toBe("pending");
    expect(f.nodes.find((n) => n.key === "plan")!.status).toBe("completed");
  });

  it("draws arrows from the plan to the first agents, between dependent agents, and from the last agents to consolidation", () => {
    const f = buildFlow(plan, []);
    const pairs = f.edges.map((e) => `${e.from}>${e.to}`).sort();
    expect(pairs).toEqual(
      [
        "plan>spec:strategy",
        "spec:strategy>spec:paid_media",
        "spec:strategy>spec:crm_automation",
        "spec:paid_media>spec:commercial",
        "spec:crm_automation>spec:commercial",
        "spec:commercial>consolidate",
        "consolidate>qa",
      ].sort(),
    );
  });

  it("independent agents all start from the plan and all feed consolidation", () => {
    const f = buildFlow({ steps: [{ agent: "seo", depends_on: [] }, { agent: "creative", depends_on: [] }] }, []);
    const pairs = f.edges.map((e) => `${e.from}>${e.to}`);
    expect(pairs).toContain("plan>spec:seo");
    expect(pairs).toContain("plan>spec:creative");
    expect(pairs).toContain("spec:seo>consolidate");
    expect(pairs).toContain("spec:creative>consolidate");
    expect(col(f, "spec:seo")).toBe(1);
  });

  it("adds the revision boxes only when a revision happened", () => {
    expect(buildFlow(plan, []).nodes.map((n) => n.key)).not.toContain("consolidate_r1");
    const f = buildFlow(plan, done("plan", "consolidate", "qa", "consolidate_r1"));
    expect(f.nodes.map((n) => n.key)).toEqual(expect.arrayContaining(["consolidate_r1", "qa_r1"]));
    expect(f.edges.map((e) => `${e.from}>${e.to}`)).toEqual(expect.arrayContaining(["qa>consolidate_r1", "consolidate_r1>qa_r1"]));
  });

  it("never overlaps boxes and keeps every box inside the canvas", () => {
    const f = buildFlow(plan, []);
    for (const a of f.nodes) {
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.x + NODE_W).toBeLessThanOrEqual(f.width);
      expect(a.y).toBeGreaterThanOrEqual(0);
      expect(a.y + 64).toBeLessThanOrEqual(f.height);
      for (const b of f.nodes) if (a !== b && a.col === b.col) expect(Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(64);
    }
  });

  it("mirrors the whole diagram for right-to-left, with arrows leaving the other side", () => {
    const ltr = buildFlow(plan, []);
    const rtl = buildFlow(plan, [], { rtl: true });
    const p = (f: typeof ltr) => f.nodes.find((n) => n.key === "plan")!;
    expect(p(ltr).x).toBeLessThan(p(rtl).x);
    expect(p(ltr).x + p(rtl).x + NODE_W).toBe(ltr.width);
    // The first arrow starts at the plan box's near edge.
    expect(Number(ltr.edges[0].path.split(" ")[1])).toBe(p(ltr).x + NODE_W);
    expect(Number(rtl.edges[0].path.split(" ")[1])).toBe(p(rtl).x);
  });

  it("survives a dependency on an agent that is not in the plan", () => {
    const f = buildFlow({ steps: [{ agent: "seo", depends_on: ["ghost"] }] }, []);
    expect(col(f, "spec:seo")).toBe(1);
    expect(f.edges.map((e) => e.from)).toContain("plan");
  });
});

describe("defaultNode", () => {
  const nodes = (s: Record<string, string>) => buildFlow(plan, Object.entries(s).map(([stepKey, status]) => ({ stepKey, status }))).nodes;
  it("prefers a failed step, then a running one, then the last finished", () => {
    expect(defaultNode(nodes({ plan: "completed", "spec:strategy": "running", qa: "incomplete" }))).toBe("qa");
    expect(defaultNode(nodes({ plan: "completed", "spec:strategy": "running" }))).toBe("spec:strategy");
    expect(defaultNode(nodes({ plan: "completed", "spec:strategy": "completed" }))).toBe("spec:strategy");
    expect(defaultNode(buildFlow(null, []).nodes)).toBe("plan");
  });
});

describe("ancestorsOf", () => {
  const f = buildFlow(plan, []);
  it("lists every box before a given one, following the arrows back", () => {
    expect(ancestorsOf("plan", f.edges)).toEqual([]);
    expect(ancestorsOf("spec:strategy", f.edges)).toEqual(["plan"]);
    expect(ancestorsOf("spec:commercial", f.edges).sort()).toEqual(["plan", "spec:crm_automation", "spec:paid_media", "spec:strategy"]);
    expect(ancestorsOf("consolidate", f.edges).sort()).toEqual(["plan", "spec:commercial", "spec:crm_automation", "spec:paid_media", "spec:strategy"]);
    expect(ancestorsOf("qa", f.edges)).toContain("consolidate");
  });
  it("an independent specialist only has the plan before it", () => {
    const g = buildFlow({ steps: [{ agent: "seo", depends_on: [] }, { agent: "creative", depends_on: [] }] }, []);
    expect(ancestorsOf("spec:seo", g.edges)).toEqual(["plan"]);
  });
  it("tells which earlier boxes are not completed", () => {
    const g = buildFlow(plan, [{ stepKey: "plan", status: "completed" }, { stepKey: "spec:strategy", status: "failed" }]);
    expect(unfinishedBefore("spec:paid_media", g)).toEqual(["spec:strategy"]);
    expect(unfinishedBefore("spec:strategy", g)).toEqual([]);
    expect(unfinishedBefore("plan", g)).toEqual([]);
  });
});

describe("a content calendar's flow", () => {
  const cal = { steps: [{ agent: "content_social", depends_on: [] }, { agent: "creative", depends_on: [] }] };
  const steps = (...s: [string, string][]) => s.map(([stepKey, status]) => ({ stepKey, status }));
  const written = steps(["plan", "completed"], ["spec:content_social", "completed"], ["spec:creative", "completed"], ["cal:1", "completed"], ["cal:2", "completed"]);

  it("shows the writing batches as one box between the specialists and the consolidation", () => {
    const f = buildFlow(cal, written);
    expect(col(f, "calendar")).toBe(2);
    expect(col(f, "consolidate")).toBe(3);
    expect(f.nodes.find((n) => n.key === "calendar")!.status).toBe("completed");
    expect(f.edges.map((e) => `${e.from}>${e.to}`)).toEqual(
      expect.arrayContaining(["spec:content_social>calendar", "spec:creative>calendar", "calendar>consolidate"]),
    );
    expect(f.edges.map((e) => e.to).filter((t) => t === "consolidate")).toHaveLength(1);
  });

  it("is failed when a batch failed, running while one runs, and blocks a re-run of later boxes", () => {
    const failed = buildFlow(cal, [...written.slice(0, 4), { stepKey: "cal:2", status: "failed" }]);
    expect(failed.nodes.find((n) => n.key === "calendar")!.status).toBe("failed");
    expect(unfinishedBefore("consolidate", failed)).toContain("calendar");
    const running = buildFlow(cal, [...written, { stepKey: "cal:3", status: "running" }]);
    expect(running.nodes.find((n) => n.key === "calendar")!.status).toBe("running");
  });

  it("has no calendar box for a run that writes no posts", () => {
    expect(buildFlow(cal, steps(["plan", "completed"])).nodes.map((n) => n.key)).not.toContain("calendar");
  });
});

describe("a run with the quality check switched off", () => {
  const plan = { steps: [{ agent: "content_social", depends_on: [] }], review: false };

  it("draws no check box", () => {
    const f = buildFlow(plan, [{ stepKey: "plan", status: "completed" }]);
    expect(f.nodes.map((n) => n.key)).toEqual(["plan", "spec:content_social", "consolidate"]);
    expect(f.edges.map((e) => e.to)).not.toContain("qa");
  });
});

describe("a calendar's account check", () => {
  const cal = { steps: [{ agent: "content_social", depends_on: [] }, { agent: "creative", depends_on: [] }] };
  const steps = (...s: [string, string][]) => s.map(([stepKey, status]) => ({ stepKey, status }));
  const checked = steps(["plan", "completed"], ["check:account", "completed"], ["spec:content_social", "running"]);

  it("is a box between the plan and the specialists, once the step exists", () => {
    const f = buildFlow(cal, checked);
    expect(f.nodes.find((n) => n.key === "check:account")).toMatchObject({ kind: "check", status: "completed" });
    expect(col(f, "plan")).toBe(0);
    expect(col(f, "check:account")).toBe(1);
    expect(col(f, "spec:content_social")).toBe(2);
    expect(col(f, "consolidate")).toBe(3);
    const pairs = f.edges.map((e) => `${e.from}>${e.to}`).sort();
    expect(pairs).toEqual(
      ["plan>check:account", "check:account>spec:content_social", "check:account>spec:creative", "spec:content_social>consolidate", "spec:creative>consolidate", "consolidate>qa"].sort(),
    );
  });

  it("is not drawn for a run without one", () => {
    const f = buildFlow(cal, steps(["plan", "completed"]));
    expect(f.nodes.map((n) => n.key)).not.toContain("check:account");
    expect(col(f, "spec:content_social")).toBe(1);
    expect(f.edges.map((e) => `${e.from}>${e.to}`)).toContain("plan>spec:content_social");
  });

  it("keeps its edges between dependent specialists", () => {
    const dep = { steps: [{ agent: "strategy", depends_on: [] }, { agent: "paid_media", depends_on: ["strategy"] }] };
    const f = buildFlow(dep, steps(["plan", "completed"], ["check:account", "completed"]));
    expect(f.edges.map((e) => `${e.from}>${e.to}`)).toEqual(
      expect.arrayContaining(["plan>check:account", "check:account>spec:strategy", "spec:strategy>spec:paid_media"]),
    );
    expect(f.edges.map((e) => `${e.from}>${e.to}`)).not.toContain("check:account>spec:paid_media");
  });

  it("offers no re-run from the check (the database rejects it), and does not hold a specialist's re-run back", () => {
    expect(canRerunFrom("check:account")).toBe(false);
    for (const key of ["plan", "spec:content_social", "calendar", "consolidate", "qa", "consolidate_r1", "qa_r1"]) expect(canRerunFrom(key)).toBe(true);
    const f = buildFlow(cal, steps(["plan", "completed"], ["check:account", "failed"]));
    expect(ancestorsOf("spec:content_social", f.edges)).toContain("check:account");
    expect(unfinishedBefore("spec:content_social", f)).toEqual([]);
  });
});

describe("buildFlow with managers", () => {
  const team = {
    managers: ["marketing", "sales"],
    steps: [
      { agent: "strategy", depends_on: [], by: "marketing" },
      { agent: "seo", depends_on: ["strategy"], by: "marketing" },
      { agent: "b2b_sales", depends_on: ["strategy"], by: "sales" },
      { agent: "commercial", depends_on: ["strategy", "seo", "b2b_sales"], by: "commercial" },
    ],
  };
  const arrows = (f: ReturnType<typeof buildFlow>) => f.edges.map((e) => `${e.from}>${e.to}`).sort();

  it("draws the direction, the briefs, the specialists, the departments' reports and the sign-off", () => {
    const f = buildFlow(team, done("plan"));
    expect(["plan", "brief:marketing", "spec:strategy", "spec:seo", "combine:marketing", "consolidate", "qa"].map((k) => col(f, k))).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(col(f, "combine:sales")).toBe(4);
    expect(col(f, "spec:commercial")).toBe(4);
    expect(arrows(f)).toEqual(
      [
        "plan>brief:marketing", "plan>brief:sales",
        "brief:marketing>spec:strategy", "brief:sales>spec:b2b_sales",
        "spec:strategy>spec:seo", "spec:strategy>spec:b2b_sales",
        "spec:seo>combine:marketing", "spec:b2b_sales>combine:sales",
        "spec:seo>spec:commercial", "spec:b2b_sales>spec:commercial",
        "combine:marketing>consolidate", "combine:sales>consolidate", "spec:commercial>consolidate",
        "consolidate>qa",
      ].sort(),
    );
  });

  it("a department's work reaches its own report even when only another department waits for it", () => {
    const f = buildFlow({ managers: ["marketing", "sales"], steps: [team.steps[0], team.steps[2]] }, []);
    expect(arrows(f)).toContain("spec:strategy>combine:marketing");
  });

  it("a manager alone has no department report before the final one", () => {
    const f = buildFlow({ managers: ["marketing"], steps: team.steps.slice(0, 2) }, []);
    expect(f.nodes.map((n) => n.key)).toEqual(["plan", "brief:marketing", "spec:strategy", "spec:seo", "consolidate", "qa"]);
    expect(arrows(f)).toContain("spec:seo>consolidate");
  });

  it("a manager with work of its own waits for the consultant, and needs no specialists", () => {
    const own = { managers: ["marketing", "sales", "bizdev"], handsOn: ["sales", "bizdev"], steps: team.steps };
    const f = buildFlow(own, []);
    expect(["spec:commercial", "combine:marketing", "combine:sales", "combine:bizdev", "consolidate"].map((k) => col(f, k))).toEqual([4, 5, 5, 5, 6]);
    for (const a of ["spec:commercial>combine:sales", "spec:commercial>combine:bizdev", "brief:bizdev>combine:bizdev", "combine:bizdev>consolidate"]) expect(arrows(f)).toContain(a);
    expect(arrows(f)).not.toContain("spec:commercial>combine:marketing");
    expect(arrows(f)).not.toContain("plan>combine:bizdev");
    expect(unfinishedBefore("combine:bizdev", f)).toContain("spec:commercial");
  });

  it("a manager alone with no specialists goes from its plan to the final report", () => {
    const f = buildFlow({ managers: ["sales"], handsOn: ["sales"], steps: [] }, []);
    expect(arrows(f)).toEqual(["brief:sales>consolidate", "consolidate>qa", "plan>brief:sales"]);
  });

  it("the consultant alone starts from the direction", () => {
    const f = buildFlow({ managers: [], steps: [{ agent: "commercial", depends_on: [], by: "commercial" }] }, []);
    expect(arrows(f)).toEqual(["consolidate>qa", "plan>spec:commercial", "spec:commercial>consolidate"]);
  });

  it("shows the managers while they are still writing their briefs", () => {
    const f = buildFlow(null, [...done("plan", "brief:marketing"), { stepKey: "brief:sales", status: "running" }]);
    expect(f.nodes.map((n) => [n.key, n.status])).toEqual([["plan", "completed"], ["brief:marketing", "completed"], ["brief:sales", "running"]]);
    expect(arrows(f)).toEqual(["plan>brief:marketing", "plan>brief:sales"]);
  });

  it("a department report needs its own specialists, not another department's", () => {
    const f = buildFlow(team, [...done("plan", "brief:marketing", "brief:sales", "spec:strategy", "spec:seo"), { stepKey: "spec:b2b_sales", status: "failed" }]);
    expect(unfinishedBefore("combine:marketing", f)).toEqual([]);
    expect(unfinishedBefore("combine:sales", f)).toEqual(["spec:b2b_sales"]);
    expect(unfinishedBefore("consolidate", f)).toContain("spec:b2b_sales");
  });

  it("reads the connected accounts before Marketing's brief, and holds no other manager back", () => {
    const f = buildFlow({ managers: ["marketing", "sales"], steps: [team.steps[0], team.steps[2]] }, done("plan", "check:facebook", "check:instagram"));
    expect(["check:instagram", "check:facebook", "brief:marketing", "brief:sales", "spec:strategy"].map((k) => col(f, k))).toEqual([1, 1, 2, 2, 3]);
    expect(f.nodes.filter((n) => n.kind === "check").map((n) => n.key)).toEqual(["check:instagram", "check:facebook"]);
    const into = arrows(f).filter((a) => a.startsWith("plan>") || a.startsWith("check:"));
    expect(into).toEqual(["check:facebook>brief:marketing", "check:instagram>brief:marketing", "plan>brief:sales", "plan>check:facebook", "plan>check:instagram"]);
    expect(canRerunFrom("check:facebook")).toBe(false);
  });

  it("an account that could not be read never holds a re-run back", () => {
    const f = buildFlow(team, [...done("plan"), { stepKey: "check:instagram", status: "failed" }]);
    expect(unfinishedBefore("brief:marketing", f)).toEqual([]);
  });
});
