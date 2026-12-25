// The questions asked before a run starts. What a deliverable needs to know is a list of profile fields
// (deliverable_types.required_inputs); start_run refuses a run while one of them has no answer.
import type { Draft, FactChange } from "@/lib/knowledge/drafts";
import { fieldByKey } from "@/lib/knowledge/fields";
import type { KnowledgeFact } from "@/lib/knowledge/queries";
import { isBlank, stepChanges, type StepProblem } from "@/lib/projects/setup";

export type InputRow = { key: string; fact: KnowledgeFact | undefined };

// The fields without a value. One already marked "I don't have this" is shown again, still marked, so
// it can be answered now; a required field cannot stay unknown, so its mark is dropped.
export function inputsToAsk(required: string[], facts: KnowledgeFact[]): InputRow[] {
  return required.flatMap((key) => {
    const field = fieldByKey(key);
    const fact = facts.find((f) => f.field === key);
    if (!field || (fact && fact.source !== "missing")) return [];
    return [{ key, fact: field.required ? undefined : fact }];
  });
}

// What to write for the social profile links typed before a run. They are never required, so an empty box
// with nothing saved writes nothing; emptying saved links marks them as missing.
export function linkAnswers(fact: KnowledgeFact | undefined, draft: Draft): { changes: FactChange[]; problems: Record<string, StepProblem> } {
  if (!fact && isBlank(draft)) return { changes: [], problems: {} };
  return stepChanges([{ key: "social_profiles", fact, draft }]);
}

// What to write to the profile. Unlike a setup step, a question left empty is not taken as unknown:
// the person says so.
export function inputAnswers(rows: (InputRow & { draft: Draft })[]): { changes: FactChange[]; problems: Record<string, StepProblem> } {
  const open = rows.filter((r) => r.draft.source !== "missing" && isBlank(r.draft));
  const { changes, problems } = stepChanges(rows.filter((r) => !open.includes(r)));
  return { changes, problems: { ...problems, ...Object.fromEntries(open.map((r) => [r.key, "required" as const])) } };
}
