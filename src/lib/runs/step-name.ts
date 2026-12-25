import type { MetaPlatform } from "@/lib/meta/oauth";
import { checkPlatform } from "./checks";
import { DIRECTOR_KEY, finalAuthor, isManager, managerKey } from "./departments";

// What a step is called: the kind of work (runs.detail.steps) and who does it (runs.agents). A plan's account
// check also has the platform it reads (accounts.platform).
export type StepName = { step?: "direction" | "plan" | "brief" | "combine" | "final" | "revision" | "qa" | "qa_r1" | "calendar" | "calendarBatch" | "accountCheck"; who?: string; n?: string; platform?: MetaPlatform };

export function stepName(key: string, run: { flow: number; managers?: readonly string[] }): StepName {
  const [kind, rest = ""] = key.split(":");
  if (kind === "spec") return { who: rest };
  if (kind === "cal") return { step: "calendarBatch", n: rest };
  if (kind === "check") {
    const platform = checkPlatform(key);
    return { step: "accountCheck", ...(platform && { platform }) };
  }
  if ((kind === "brief" || kind === "combine") && isManager(rest)) return { step: kind, who: managerKey(rest) };
  if (key === "plan") return run.flow === 2 ? { step: "direction", who: DIRECTOR_KEY } : { step: "plan", who: finalAuthor(undefined) };
  if (key === "consolidate" || key === "consolidate_r1") return { step: key === "consolidate" ? "final" : "revision", who: finalAuthor(run.managers) };
  return { step: key as StepName["step"] };
}
