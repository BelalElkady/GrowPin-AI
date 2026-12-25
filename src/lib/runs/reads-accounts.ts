import type { MetaPlatform } from "@/lib/meta/oauth";
import { departmentOf } from "./departments";

type Type = { key: string; coreAgents: string[]; optionalAgents: string[]; managers: string[] };

// Whether a plan starts from the client's own social accounts: it does when Marketing takes part, which the
// worker decides the same way (src/worker/core/run.ts). "maybe" is a brief that names nobody: the Commercial
// Director reads it first. A content calendar goes by its channel instead (calendarPlatforms).
export function readsAccounts(type: Type, requested: string[], team: string[] | null, active: string[]): "yes" | "maybe" | "no" {
  const named = [...type.coreAgents, ...type.optionalAgents];
  if (named.length === 0 && type.managers.length === 0) return "maybe";
  const joining = [...named, ...requested].filter((a) => active.includes(a) && (!team || team.includes(a)));
  return type.managers.includes("marketing") || joining.some((a) => departmentOf(a) === "marketing") ? "yes" : "no";
}

// The account a calendar's channel is read from. None for a channel GrowPin cannot read.
export const calendarPlatforms = (channel: string | null): MetaPlatform[] =>
  channel === "instagram" || channel === "facebook" ? [channel] : [];
