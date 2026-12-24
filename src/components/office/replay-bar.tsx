"use client";

import { PauseIcon, PlayIcon, RotateCcwIcon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Replay } from "@/lib/runs/replay";

const TICK_MS = 200;
const RATES = [1, 2, 4] as const;

// Where a replay is: `time` is null while the office shows the present. `jumps` counts the moves that
// were not made by time passing (start, a move along the bar, back to now).
export function useReplay(replay: Replay | null) {
  const [position, setTime] = useState<number | null>(null);
  const [running, setPlaying] = useState(false);
  const [rate, setRate] = useState<number>(1);
  const [jumps, setJumps] = useState(0);
  const length = replay?.length ?? 0;
  // A run that is started again has no replay, and the office goes back to the present by itself.
  const time = replay ? position : null;
  const ended = time !== null && time >= length;
  const playing = running && time !== null && !ended;

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setTime((t) => Math.min(length, (t ?? 0) + (TICK_MS / 1000) * rate)), TICK_MS);
    return () => clearInterval(id);
  }, [playing, rate, length]);

  const jump = (to: number | null) => {
    setTime(to);
    setJumps((n) => n + 1);
  };
  return {
    time,
    playing,
    ended,
    rate,
    jumps,
    setRate,
    start: () => {
      jump(0);
      setPlaying(true);
    },
    toggle: () => setPlaying(!playing),
    seek: (to: number) => jump(to),
    close: () => {
      jump(null);
      setPlaying(false);
    },
  };
}

export function ReplayBar({ film, length }: { film: ReturnType<typeof useReplay>; length: number }) {
  const t = useTranslations("office.replay");
  if (film.time === null)
    return (
      <Button type="button" variant="outline" className="self-start" onClick={film.start} data-testid="replay-open">
        <PlayIcon aria-hidden />
        {t("open")}
      </Button>
    );
  const label = film.ended ? t("again") : film.playing ? t("pause") : t("play");
  const at = t("at", { at: Math.round(film.time), total: length });
  return (
    <div className="flex flex-col gap-2 rounded-2xl border bg-card p-3 shadow-card" data-testid="replay-bar">
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="outline" size="icon" aria-label={label} title={label} onClick={film.ended ? film.start : film.toggle} data-testid="replay-play">
          {film.ended ? <RotateCcwIcon aria-hidden /> : film.playing ? <PauseIcon aria-hidden /> : <PlayIcon aria-hidden />}
        </Button>
        <input
          type="range"
          min={0}
          max={length}
          step={0.5}
          value={film.time}
          onChange={(e) => film.seek(Number(e.target.value))}
          aria-label={t("time")}
          aria-valuetext={at}
          className="min-w-32 flex-1 accent-primary"
          data-testid="replay-time"
        />
        <span className="text-xs text-muted-foreground tabular-nums">{at}</span>
        <div role="group" aria-label={t("speed")} className="flex gap-1">
          {RATES.map((r) => (
            <Button key={r} type="button" size="sm" variant={r === film.rate ? "default" : "outline"} aria-pressed={r === film.rate} onClick={() => film.setRate(r)} data-testid={`replay-speed-${r}`}>
              <span dir="ltr">{r}x</span>
            </Button>
          ))}
        </div>
        <Button type="button" variant="outline" size="sm" onClick={film.close} data-testid="replay-close">
          <XIcon aria-hidden />
          {t("close")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{t("hint")}</p>
    </div>
  );
}
