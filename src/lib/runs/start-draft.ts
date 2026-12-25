// The start window's answers, kept in the browser tab while the person signs in to Facebook from it, so
// they come back to what they had typed. Cleared once the window is closed or the run has started.
import type { Draft } from "@/lib/knowledge/drafts";
import { EMPTY_CALENDAR, type CalendarDraft } from "@/lib/reports/calendar-draft";
import { RUN_LANGUAGES } from "./validate";

export type StartDraft = {
  language: (typeof RUN_LANGUAGES)[number];
  brief: string;
  requested: string[];
  calendar: CalendarDraft;
  edits: Record<string, Draft>;
};

const keyOf = (clientId: string) => `growpin:start-run:${clientId}`;

// Storage can be missing (on the server) or refused (private windows): the answers are then not kept.
export function saveStartDraft(clientId: string, draft: StartDraft): void {
  try {
    sessionStorage.setItem(keyOf(clientId), JSON.stringify(draft));
  } catch {}
}

export function clearStartDraft(clientId: string): void {
  try {
    sessionStorage.removeItem(keyOf(clientId));
  } catch {}
}

export function readStartDraft(clientId: string): StartDraft | null {
  try {
    const d = JSON.parse(sessionStorage.getItem(keyOf(clientId)) ?? "null") as Partial<StartDraft> | null;
    if (!d) return null;
    return {
      language: RUN_LANGUAGES.find((l) => l === d.language) ?? "en",
      brief: d.brief ?? "",
      requested: d.requested ?? [],
      calendar: { ...EMPTY_CALENDAR, ...d.calendar },
      edits: d.edits ?? {},
    };
  } catch {
    return null;
  }
}
