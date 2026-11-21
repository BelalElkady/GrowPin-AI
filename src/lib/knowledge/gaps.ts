import { FIELDS } from "./fields";
import type { FactSource } from "./sources";

export type FactRow = { field: string; value: unknown; source: FactSource };

export type Gap = { key: string; reason: "absent" | "missing" | "outdated" };

// One entry per required field with no fact, or a fact marked missing/outdated.
export function computeGaps(facts: FactRow[]): Gap[] {
  const gaps: Gap[] = [];
  for (const f of FIELDS) {
    if (!f.required) continue;
    const row = facts.find((r) => r.field === f.key);
    if (!row) gaps.push({ key: f.key, reason: "absent" });
    else if (row.source === "missing" || row.source === "outdated")
      gaps.push({ key: f.key, reason: row.source });
  }
  return gaps;
}
