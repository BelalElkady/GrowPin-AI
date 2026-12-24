"use client";

import { CoffeeIcon, HandIcon, RotateCcwIcon } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { StatusIcon } from "@/components/runs/status-icon";
import { Button } from "@/components/ui/button";
import { officeOf, startsFromBreak, walksBetween, type Mood, type Office, type OfficeRun } from "@/lib/runs/office";
import type { Replay } from "@/lib/runs/replay";
import { cn } from "@/lib/utils";
import { ReplayBar, useReplay } from "./replay-bar";
import type { Stage } from "./stage";
import { useRoleName } from "./use-role-name";

const STATUS: Partial<Record<Mood, string>> = { working: "running", done: "completed", failed: "failed", stopped: "cancelled", ready: "pending", briefed: "queued" };

function MoodIcon({ mood }: { mood: Mood }) {
  if (mood === "asking") return <HandIcon className="size-4 shrink-0 text-warning" aria-hidden />;
  if (mood === "break") return <CoffeeIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />;
  return <StatusIcon status={STATUS[mood]!} />;
}

// One sentence on what is happening now.
function useNow(office: Office): string {
  const t = useTranslations("office.now");
  const format = useFormatter();
  const name = useRoleName();
  const of = (mood: Mood) => office.people.filter((p) => p.mood === mood).map((p) => name(p.id));
  const [asking] = of("asking");
  if (asking) return t("asking", { name: asking });
  const working = of("working");
  if (working.length) return t("working", { names: format.list(working), count: working.length });
  const failed = of("failed");
  if (failed.length) return t("failed", { names: format.list(failed) });
  if (office.active) return t("waiting");
  if (office.report) return t("done");
  return office.people.some((p) => p.node) ? t("stopped") : t("break");
}

// The office and, in ordinary text, the same thing: what is happening now and everyone's state. The
// picture itself is hidden from screen readers; the list of people does all it does.
export function OfficeView({
  office: present,
  replay = null,
  team = null,
  selected,
  onPick,
  onFail,
  slowHint,
}: {
  office: Office;
  /** The finished run, to be watched again. */
  replay?: Replay | null;
  team?: string[] | null;
  selected: string | null;
  /** A person, or "board" for the report. */
  onPick: (id: string) => void;
  onFail: () => void;
  slowHint: string;
}) {
  const t = useTranslations("office");
  const locale = useLocale();
  const name = useRoleName();
  const film = useReplay(replay);
  const past: OfficeRun | null = replay && film.time !== null ? replay.at(film.time) : null;
  const office = past ? officeOf(past, team) : present;
  const now = useNow(office);
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef(new Map<string, HTMLElement>());
  const [stage, setStage] = useState<Stage | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const [slow, setSlow] = useState(false);
  const shown = useRef<Office | null>(null);
  const jumped = useRef(0);
  const pick = useEffectEvent((id: string) => onPick(id));

  useEffect(() => {
    let gone = false;
    let made: Stage | null = null;
    void (async () => {
      try {
        const { Stage } = await import("./stage");
        if (gone) return;
        const next = await Stage.create({
          canvas: canvas.current!,
          labelOf: (id) => labels.current.get(id) ?? null,
          onPick: (id) => pick(id),
          onSlow: () => setSlow(true),
        });
        if (gone) return next.dispose();
        made = next;
        shown.current = null;
        setStage(next);
        setState("ready");
      } catch (e) {
        console.error("office", e);
        if (!gone) setState("failed");
      }
    })();
    return () => {
      gone = true;
      made?.dispose();
    };
  }, []);

  // The page asks for fresh numbers every few seconds; only a real change moves anyone.
  useEffect(() => {
    if (!stage) return;
    const before = shown.current;
    // A replay starts from the break, and a move along its time bar is no walk.
    if (jumped.current !== film.jumps) {
      jumped.current = film.jumps;
      if (film.time === 0) stage.show(officeOf(null, team), { jump: true });
      shown.current = office;
      return stage.show(office, film.time === 0 ? {} : { jump: true });
    }
    if (before && JSON.stringify(before) === JSON.stringify(office)) return;
    shown.current = office;
    stage.show(office, before ? { walks: walksBetween(before, office) } : { fromBreak: startsFromBreak(office) });
  }, [stage, office, film.jumps, film.time, team]);

  useEffect(() => {
    stage?.setSpeed(film.time === null ? 1 : film.playing || film.ended ? film.rate : 0);
  }, [stage, film.time, film.playing, film.ended, film.rate]);

  useEffect(() => stage?.select(selected), [stage, selected]);

  if (state === "failed")
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-5 text-sm shadow-card" role="alert" data-testid="office-failed">
        {t("failed")}
        <Button type="button" variant="outline" size="sm" onClick={onFail}>
          {t("close")}
        </Button>
      </div>
    );

  return (
    <div className="flex flex-col gap-3" data-testid="office" data-state={state}>
      <p className="text-sm font-semibold" aria-live="polite" data-testid="office-now">
        {now}
      </p>
      {slow && (
        <p className="text-sm text-muted-foreground" data-testid="office-slow">
          {slowHint}
        </p>
      )}
      <div className="relative">
        {/* The room is the same in Arabic; only its names follow the reading direction. */}
        <div aria-hidden dir="ltr" className="relative aspect-[4/3] overflow-hidden rounded-2xl sm:aspect-auto sm:h-[min(62svh,40rem)] sm:min-h-80 border bg-muted/60 shadow-card" data-testid="office-canvas">
          <canvas ref={canvas} className="block size-full cursor-grab active:cursor-grabbing" />
          <div className="pointer-events-none absolute inset-0">
            {office.people.map((p) => (
              <button
                key={p.id}
                type="button"
                tabIndex={-1}
                ref={(el) => {
                  if (el) labels.current.set(p.id, el);
                  else labels.current.delete(p.id);
                }}
                onClick={() => onPick(p.id)}
                className={cn(
                  "absolute start-0 top-0 rounded-full border bg-card px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap opacity-0 shadow-card transition-opacity duration-200 sm:text-xs",
                  p.mood === "break" && "text-muted-foreground",
                  p.mood === "asking" && "border-warning",
                  p.mood === "failed" && "border-destructive",
                  p.id === selected && "ring-2 ring-primary",
                )}
              >
                <span dir={locale === "ar" ? "rtl" : "ltr"} className="flex items-center gap-1">
                  <MoodIcon mood={p.mood} />
                  {name(p.id)}
                </span>
              </button>
            ))}
          </div>
          {state === "loading" && <p className="absolute inset-0 grid place-items-center text-sm text-muted-foreground">{t("loading")}</p>}
        </div>
        {state === "ready" && (
          <Button type="button" variant="outline" size="icon" className="absolute end-3 top-3" aria-label={t("reset")} title={t("reset")} onClick={() => stage?.resetView()}>
            <RotateCcwIcon aria-hidden />
          </Button>
        )}
        {film.time !== null && (
          <span className="absolute start-3 top-3 rounded-full bg-primary px-3 py-1 text-xs font-bold text-primary-foreground" data-testid="replay-label">
            {t("replay.label")}
          </span>
        )}
      </div>
      {replay && state === "ready" && <ReplayBar film={film} length={replay.length} />}
      <ul className="flex flex-wrap gap-1.5" aria-label={t("people")} data-testid="office-people">
        {office.people.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              aria-pressed={p.id === selected}
              data-testid={`office-person-${p.id}`}
              data-mood={p.mood}
              onClick={() => onPick(p.id)}
              className={cn(
                "flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring",
                p.id === selected && "ring-2 ring-primary",
              )}
            >
              <MoodIcon mood={p.mood} />
              <span className="font-semibold">{name(p.id)}</span>
              <span className="text-muted-foreground">{t(`mood.${p.mood}`)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
