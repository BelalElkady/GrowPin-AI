// The managers' part of a run (runs.flow = 2): who is needed, what each is asked, and how their briefs
// become one plan. Pure: the steps themselves are run by advanceRun.
import { CONSULTANT, departmentOf, MANAGERS, DEPARTMENTS, type Department, type Manager } from "@/lib/runs/departments";
import { MAX_PLAN_QUESTIONS, type PlanInput, type PlanStep } from "./plan";
import { section } from "./section";
import type { StepSpec } from "./types";

// "by" is the department a step belongs to. A plan without managers is one Director's.
export type TeamPlan = Omit<PlanInput, "steps"> & { steps: (PlanStep & { by?: Department })[]; managers?: Manager[] };

export const BRIEF_AGENT: Record<Manager, string> = { marketing: "director_plan", sales: "sales_brief", bizdev: "bizdev_brief" };
export const COMBINE_AGENT: Record<Manager, string> = { marketing: "director_consolidate", sales: "sales_combine", bizdev: "bizdev_combine" };
export const ROUTE_AGENT = "commercial_route";
export const SIGNOFF_AGENT = "commercial_signoff";

const TITLE: Record<Department, string> = {
  marketing: "Marketing Manager",
  sales: "Sales Manager",
  bizdev: "Business Development Manager",
  commercial: "Commercial Consultant",
};
const DEPARTMENT_NAME: Record<"en" | "ar", Record<Department, string>> = {
  en: { marketing: "Marketing", sales: "Sales", bizdev: "Business development", commercial: "the Commercial Consultant" },
  ar: { marketing: "التسويق", sales: "المبيعات", bizdev: "تطوير الأعمال", commercial: "المستشار التجاري" },
};
const STANDARD = {
  en: {
    needs: "This deliverable goes to: ",
    brief: "Plan your department's part of this deliverable and brief your specialists.",
    consultant: "Check the offer, prices, margins and budget behind what the other specialists propose, and say whether the numbers work.",
  },
  ar: {
    needs: "هذا المُخرَج من عمل: ",
    brief: "خطّط جزء إدارتك من هذا المُخرَج وكلّف متخصصيك بمهامهم.",
    consultant: "راجع العرض والأسعار وهوامش الربح والميزانية وراء ما يقترحه المتخصصون الآخرون، وبيّن هل الأرقام مجدية.",
  },
};

const unique = <T>(v: T[]) => [...new Set(v)];

// The departments these agents work in, managers first.
export function departmentsOf(agents: string[]): Department[] {
  const used = new Set(agents.map(departmentOf));
  return [...MANAGERS, "commercial" as const].filter((d) => used.has(d));
}

// A go-to-market plan, and a deliverable that names no agents, need someone to read the brief before
// it is known who works on it. For the others the agents already say.
export const readsBriefFirst = (typeKey: string, core: string[]) => typeKey === "go_to_market" || core.length === 0;

// The direction of a deliverable whose departments are known: no model, no cost.
export function fixedRoute(departments: Department[], language: "en" | "ar"): PlanInput {
  const t = STANDARD[language];
  return {
    objective: `${t.needs}${departments.map((d) => DEPARTMENT_NAME[language][d]).join(language === "ar" ? "، " : ", ")}.`,
    gaps: [],
    assumptions: [],
    questions: [],
    steps: departments.map((d) => ({ agent: d, task: d === "commercial" ? t.consultant : t.brief, depends_on: [], rationale: "Set by the deliverable" })),
    omissions: [],
  };
}

// "optional" are the deliverable's specialists who join when they are on the team; "allowed" holds everyone
// this run may use, so it already leaves out those who are not.
export type RunNeeds = { typeKey: string; typeName: string | null; core: string[]; optional: string[]; requested: string[]; allowed: string[] };

const deliverable = (n: RunNeeds, core: string[]) =>
  section("DELIVERABLE TYPE", `${n.typeKey}${n.typeName ? ` (${n.typeName})` : ""}. Core agents: ${core.join(", ") || "none"}`);

type Base = Pick<StepSpec, "runId" | "language" | "dependsOn" | "task">;

export function routeSpec(base: Base, context: string, n: RunNeeds): StepSpec {
  const departments = departmentsOf(n.allowed);
  const core = departmentsOf([...n.core, ...n.requested].filter((a) => n.allowed.includes(a)));
  const who = departments.map((d) =>
    d === "commercial" ? `- ${d}: ${TITLE[d]}` : `- ${d}: ${TITLE[d]}, with ${(DEPARTMENTS[d] as readonly string[]).filter((a) => n.allowed.includes(a)).join(", ")}`,
  );
  return {
    ...base,
    stepKey: "plan",
    agentKey: ROUTE_AGENT,
    kind: "planner",
    userMessage:
      context +
      section("AVAILABLE AGENTS", departments.join(", ")) +
      section('DEPARTMENTS (use only these keys as "agent")', who.join("\n")) +
      deliverable(n, core) +
      section("REQUESTED AGENTS", n.requested.join(", ") || "none"),
    planCheck: { specialists: departments, core, requested: [], allowed: departments },
  };
}

// One manager's brief: its own specialists only. It may wait for another department's agents by name.
export function briefSpec(base: Base, context: string, n: RunNeeds, route: PlanInput, manager: Manager): StepSpec {
  const mine = (agents: string[]) => agents.filter((a) => departmentOf(a) === manager);
  const needed = new Set(route.steps.map((s) => s.agent));
  const own = mine(n.allowed);
  // Whoever joined is briefed like a core specialist: left out only with a reason.
  const core = mine([...n.core, ...n.optional]).filter((a) => own.includes(a));
  const others = n.allowed.filter((a) => a !== CONSULTANT && departmentOf(a) !== manager && needed.has(departmentOf(a)));
  const direction = route.steps.find((s) => s.agent === manager)?.task ?? "";
  return {
    ...base,
    stepKey: `brief:${manager}`,
    agentKey: BRIEF_AGENT[manager],
    kind: "planner",
    task: direction,
    userMessage:
      context +
      section(
        "YOUR ROLE IN THIS RUN",
        `You are the ${TITLE[manager]}. The Commercial Director leads the run. Brief only your own specialists, listed under AVAILABLE AGENTS. ` +
          "Other departments are briefed by their own managers at the same time. " +
          (needed.has("commercial") ? "The Commercial Consultant checks prices, margins and budget after your specialists, so do not plan that step. " : "") +
          "Ask at most 4 questions, only about your own department's work.",
      ) +
      section("DIRECTION FROM THE COMMERCIAL DIRECTOR", `${route.objective}\n${direction}`) +
      (route.questions.length ? section("QUESTIONS ALREADY ASKED (do not repeat them)", route.questions.map((q) => `- ${q}`).join("\n")) : "") +
      section("AVAILABLE AGENTS", own.join(", ")) +
      (others.length
        ? section("IN OTHER DEPARTMENTS", `${others.join(", ")}\nA step of yours may depend on one of these when it truly needs that work. Never add a step for them.`)
        : "") +
      deliverable(n, core) +
      section("REQUESTED AGENTS", mine(n.requested).join(", ") || "none"),
    planCheck: { specialists: own, core, requested: mine(n.requested), allowed: own, others },
  };
}

// Each department's questions in turn, so none is crowded out; the same question once.
function mergeQuestions(lists: string[][]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++)
    for (const l of lists) {
      const key = l[i]?.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(l[i].trim());
    }
  return out;
}

// One plan from the managers' briefs. A wait for an agent of another department stays only when that
// agent is in the run and it makes no circle. The consultant works last, from everyone's work.
export function mergeBriefs(route: PlanInput, briefs: { manager: Manager; plan: PlanInput }[], consultantTask: string | null): TeamPlan {
  const steps = briefs.flatMap(({ manager, plan }) => plan.steps.map((s) => ({ ...s, by: manager as Department })));
  const by = new Map(steps.map((s) => [s.agent, s.by]));
  const waits = new Map(steps.map((s) => [s.agent, s.depends_on.filter((d) => by.get(d) === s.by)]));
  const reaches = (from: string, to: string): boolean => from === to || (waits.get(from) ?? []).some((d) => reaches(d, to));
  for (const s of steps)
    for (const d of s.depends_on)
      if (by.has(d) && by.get(d) !== s.by && !reaches(d, s.agent)) waits.get(s.agent)!.push(d);
  const merged: TeamPlan["steps"] = steps.map((s) => ({ ...s, depends_on: unique(waits.get(s.agent)!) }));
  if (consultantTask)
    merged.push({ agent: CONSULTANT, task: consultantTask, depends_on: steps.map((s) => s.agent), rationale: "Checks the numbers behind the plan", by: "commercial" });
  const all = [route, ...briefs.map((b) => b.plan)];
  const questions = mergeQuestions(all.map((p) => p.questions));
  return {
    objective: route.objective,
    // A question too many is not lost: it is a gap.
    gaps: unique([...all.flatMap((p) => p.gaps), ...questions.slice(MAX_PLAN_QUESTIONS)]),
    assumptions: unique(all.flatMap((p) => p.assumptions)),
    questions: questions.slice(0, MAX_PLAN_QUESTIONS),
    steps: merged,
    omissions: all.flatMap((p) => p.omissions),
    managers: briefs.map((b) => b.manager),
  };
}

export const managersIn = (route: PlanInput): Manager[] => MANAGERS.filter((m) => route.steps.some((s) => s.agent === m));

// What a manager is told when it writes: its department's part, or the whole report when it is alone.
export function writerRole(manager: Manager, alone: boolean): string {
  return section(
    "YOUR ROLE IN THIS RUN",
    `You are the ${TITLE[manager]}. Check your specialists' work against the brief and the evidence before you use it. ` +
      (alone
        ? "Yours is the only department in this run, so what you write is the final report."
        : "Write only your department's part of the report. The Commercial Director puts the departments' parts together."),
  );
}
export const partTitle = (m: Manager) => `${TITLE[m]}'s part`;
