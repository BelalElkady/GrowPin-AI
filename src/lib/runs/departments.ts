// The departments of the AI team, and which agents work in each. The Commercial Director leads the
// managers; the Commercial Consultant answers to the Director and has no manager. Business Development has
// no specialists: its manager does the work.
export const DEPARTMENTS = {
  marketing: ["strategy", "paid_media", "seo", "content_social", "creative", "cro", "analytics"],
  sales: ["b2b_sales", "crm_automation", "sales_planner"],
  bizdev: [],
} as const satisfies Record<string, readonly string[]>;

export type Manager = keyof typeof DEPARTMENTS;
export type Department = Manager | "commercial";

export const MANAGERS = Object.keys(DEPARTMENTS) as Manager[];
export const CONSULTANT = "commercial";

// The managers who also do work of their own: they take the commercial plan and apply it with customers.
// They can work without a specialist.
export const HANDS_ON = ["sales", "bizdev"] as const satisfies readonly Manager[];
export const isHandsOn = (m: string): boolean => (HANDS_ON as readonly string[]).includes(m);

// Agents whose work went to a manager. They are in older runs and reports, and are never offered again.
export const RETIRED: Record<string, Manager> = { sales_enablement: "sales", partnerships: "bizdev" };

export const isManager = (v: unknown): v is Manager => MANAGERS.includes(v as Manager);

export function departmentOf(agent: string): Department {
  if (agent === CONSULTANT) return "commercial";
  if (RETIRED[agent]) return RETIRED[agent];
  // An agent no list names is briefed by marketing, never lost.
  return MANAGERS.find((m) => (DEPARTMENTS[m] as readonly string[]).includes(agent)) ?? "marketing";
}

// The name of a role in the messages (runs.agents) and in a shared report.
export const managerKey = (m: Manager) => `${m}_manager` as const;
export const DIRECTOR_KEY = "commercial_director";

// Who writes the final report: the only manager in the run, or the Commercial Director. A run without
// managers (a calendar, or one from before they existed) is written by marketing.
export function finalAuthor(managers: readonly string[] | undefined): string {
  if (!managers) return managerKey("marketing");
  return managers.length === 1 && isManager(managers[0]) ? managerKey(managers[0]) : DIRECTOR_KEY;
}

// Whose section of the report a step holds: a department's part or a specialist's work. Null for the rest.
export function sectionAuthor(stepKey: string): string | null {
  const [kind, who] = stepKey.split(":");
  if (kind === "spec" && who) return who;
  return kind === "combine" && isManager(who) ? managerKey(who) : null;
}

// A finished report's sections: the departments' parts, then the specialists' work, in the order given.
export function reportParts<T extends { stepKey: string; status: string; narrative: string | null }>(steps: T[]): (T & { agent: string; narrative: string })[] {
  const parts = steps.flatMap((s) => {
    const agent = sectionAuthor(s.stepKey);
    return agent && s.status === "completed" && s.narrative ? [{ ...s, agent, narrative: s.narrative }] : [];
  });
  return [...parts.filter((p) => p.stepKey.startsWith("combine:")), ...parts.filter((p) => !p.stepKey.startsWith("combine:"))];
}
