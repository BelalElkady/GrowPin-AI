// The AI team of a project: who may be on it, and what it can make.

import { CONSULTANT, DEPARTMENTS } from "@/lib/runs/departments";

export const TEAM_LEAD = CONSULTANT;
export const TEAM_GROUPS = DEPARTMENTS;

type Type = { key: string; coreAgents: string[] };

// The agents a deliverable needs that are not on the team. A content calendar is planned by its
// content specialist alone (start_run applies the same rule), and an agent the platform has switched
// off is never asked for. No team means every agent.
export function missingAgents(type: Type, team: string[] | null, active: string[]): string[] {
  if (!team) return [];
  const core = type.key === "content_calendar" ? ["content_social"] : type.coreAgents;
  return core.filter((a) => active.includes(a) && !team.includes(a));
}
