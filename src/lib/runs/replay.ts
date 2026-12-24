// A finished run played again, from the times saved with its steps. Only the last attempt of each step is
// saved, so that is what is shown.

import type { OfficeRun } from "./office";

export const REPLAY_SECONDS = 45;
const GAP = 1; // seconds left of a time in which nobody worked

export type TimedStep = { stepKey: string; status: string; startedAt: string | null; finishedAt: string | null };
export type TimedRun = Omit<OfficeRun, "steps"> & { steps: TimedStep[] };
/** `at` is the run as it was that many seconds into the replay; from `length` on, as it is now. */
export type Replay = { length: number; at: (seconds: number) => OfficeRun };

const ACTIVE = ["draft", "queued", "running", "waiting_for_input"];

export function replayOf(run: TimedRun): Replay | null {
  if (ACTIVE.includes(run.status)) return null;
  const timed = run.steps.filter((s) => s.startedAt);
  if (!timed.length) return null;
  const last = Math.max(...run.steps.flatMap((s) => [s.startedAt, s.finishedAt]).flatMap((t) => (t ? [Date.parse(t)] : [])));
  const spans = timed
    .map((s) => {
      const start = Date.parse(s.startedAt!);
      return { step: s, start, end: Math.max(start, s.finishedAt ? Date.parse(s.finishedAt) : last) };
    })
    .sort((a, b) => a.start - b.start);

  // The stretches in which someone worked. Each keeps its share of the replay; what lies between is cut.
  const busy: { start: number; end: number }[] = [];
  for (const { start, end } of spans) {
    const now = busy.at(-1);
    if (now && start <= now.end) now.end = Math.max(now.end, end);
    else busy.push({ start, end });
  }
  // The moment one step hands over to the next is no gap.
  const joined = busy.reduce<typeof busy>((all, b) => {
    const now = all.at(-1);
    if (now && b.start - now.end < 2000) now.end = b.end;
    else all.push({ ...b });
    return all;
  }, []);
  const worked = Math.max(1, joined.reduce((n, b) => n + b.end - b.start, 0));
  const gap = Math.min(GAP, REPLAY_SECONDS / 2 / Math.max(1, joined.length - 1));
  const scale = (REPLAY_SECONDS - gap * (joined.length - 1)) / worked;
  const secondOf = (time: number) => {
    let s = 0;
    for (const [i, b] of joined.entries()) {
      if (time <= b.end) return s + Math.max(0, time - b.start) * scale;
      s += (b.end - b.start) * scale + (i < joined.length - 1 ? gap : 0);
    }
    return s;
  };
  const moments = spans.map((x) => ({ step: x.step, from: secondOf(x.start), to: secondOf(x.end) }));
  // Who works on it is decided by the plan and, with managers, by their briefs.
  const planned = Math.max(0, ...moments.filter((m) => m.step.stepKey === "plan" || m.step.stepKey.startsWith("brief:")).map((m) => m.to));
  const bare = ({ stepKey, status }: TimedStep) => ({ stepKey, status });

  return {
    length: REPLAY_SECONDS,
    at(seconds) {
      const { flow, plan, status, hasReport } = run;
      if (seconds >= REPLAY_SECONDS) return { flow, plan, status, hasReport, steps: run.steps.map(bare) };
      return {
        flow,
        status: "running",
        plan: seconds >= planned ? plan : null,
        steps: moments.filter((m) => m.from <= seconds).map((m) => (seconds < m.to ? { stepKey: m.step.stepKey, status: "running" } : bare(m.step))),
        hasReport: false,
      };
    },
  };
}
