// Which go-to-market playbook a project follows. The playbooks themselves are the worker's
// (src/worker/core/playbooks.ts): their text never reaches a browser.
export const PLAYBOOKS = ["b2b", "b2c", "hybrid"] as const;
export type PlaybookKey = (typeof PLAYBOOKS)[number];

// By the profile's business_model. A marketplace sells to two sides: sellers and buyers.
const BY_MODEL = new Map<unknown, PlaybookKey>([
  ["b2b", "b2b"],
  ["b2c", "b2c"],
  ["d2c", "b2c"],
  ["marketplace", "hybrid"],
  ["hybrid", "hybrid"],
]);

// Null for every other deliverable, and for a project that has not said how it sells.
export const playbookOf = (typeKey: string, businessModel: unknown): PlaybookKey | null =>
  typeKey === "go_to_market" ? (BY_MODEL.get(businessModel) ?? null) : null;
