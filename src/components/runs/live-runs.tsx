"use client";

import { ChevronDownIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Link, usePathname } from "@/i18n/navigation";
import { getActiveRunsAction } from "@/lib/runs/actions";
import { isManager, managerKey } from "@/lib/runs/departments";
import type { LivePhase } from "@/lib/runs/live";
import type { LiveRun } from "@/lib/runs/queries";
import { cn } from "@/lib/utils";

const POLL_MS = 4000;

// A small card pinned to the corner of every agency page while a workflow is going: which one,
// what it is doing and how far along, with a link into it. It asks for fresh numbers every few
// seconds (only while the tab is visible) and goes away by itself when nothing is running.
export function LiveRuns({
  agencyId,
  initial,
  typeNames,
}: {
  agencyId: string;
  initial: LiveRun[];
  typeNames: Record<string, { en: string; ar: string }>;
}) {
  const t = useTranslations("liveRuns");
  const ta = useTranslations("runs.agents");
  const locale = useLocale();
  const pathname = usePathname();
  const [all, setRuns] = useState<LiveRun[]>(initial);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      if (document.visibilityState === "hidden") return;
      const res = await getActiveRunsAction(agencyId);
      if (!cancelled && res.ok) setRuns(res.data.runs);
    };
    void tick();
    const id = setInterval(tick, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [agencyId, pathname, initial]);

  // The run being looked at already shows its own progress, so it is not repeated in the corner.
  const runs = all.filter((r) => !pathname.includes(`/runs/${r.id}`));
  if (runs.length === 0) return null;

  const phaseText = (r: LiveRun) => {
    if (r.status === "queued") return t("phase.queued");
    if (r.status === "waiting_for_input") return t("phase.answer");
    const p: LivePhase = r.phase;
    if (p.kind === "agent") return t("phase.agent", { agent: ta.has(p.agent) ? ta(p.agent) : p.agent });
    if (p.kind === "briefing" || p.kind === "combining") return t(`phase.${p.kind}`, { manager: isManager(p.manager) ? ta(managerKey(p.manager)) : p.manager });
    return t(`phase.${p.kind}`);
  };

  return (
    <aside
      data-testid="live-runs"
      aria-live="polite"
      className="fixed bottom-4 end-4 z-30 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border bg-card shadow-lift motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-4 motion-safe:duration-500"
    >
      <button
        type="button"
        onClick={() => setCollapsed((c) => !c)}
        aria-expanded={!collapsed}
        aria-label={collapsed ? t("expand") : t("collapse")}
        data-testid="live-runs-toggle"
        className="flex w-full items-center gap-2.5 px-4 py-3 text-start text-sm font-semibold hover:bg-muted/50"
      >
        <span className="relative flex size-2.5 shrink-0" aria-hidden>
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-60 motion-reduce:animate-none" />
          <span className="relative inline-flex size-2.5 rounded-full bg-primary" />
        </span>
        <span className="flex-1">{t("title", { count: runs.length })}</span>
        <ChevronDownIcon className={cn("size-4 text-muted-foreground transition-transform", collapsed && "rotate-180")} aria-hidden />
      </button>
      {!collapsed && (
        <>
          <ul className="max-h-[60svh] divide-y overflow-y-auto border-t">
            {runs.map((r) => {
              const typeName = typeNames[r.typeKey];
              const pct = r.total ? Math.round((r.done / r.total) * 100) : 0;
              return (
                <li key={r.id}>
                  <Link
                    href={`/app/${agencyId}/runs/${r.id}`}
                    data-testid="live-run"
                    data-status={r.status}
                    className="flex flex-col gap-2 px-4 py-3 hover:bg-muted/50"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="min-w-0 text-sm font-medium leading-snug">
                        <bdi className="block truncate">{r.clientName}</bdi>
                        <span className="block truncate text-xs font-normal text-muted-foreground">
                          {typeName ? (locale === "ar" ? typeName.ar : typeName.en) : r.typeKey}
                        </span>
                      </span>
                      <span
                        className={cn(
                          "shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold",
                          r.status === "running" && "border-primary/40 bg-primary/10",
                          r.status === "waiting_for_input" && "border-warning/40 bg-warning/12 text-warning",
                        )}
                      >
                        {t(`status.${r.status as "queued" | "running" | "waiting_for_input"}`)}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">{phaseText(r)}</p>
                    {r.status !== "queued" && (
                      <div className="flex items-center gap-2">
                        <div
                          role="progressbar"
                          aria-valuemin={0}
                          aria-valuemax={r.total ?? undefined}
                          aria-valuenow={r.total ? r.done : undefined}
                          className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
                        >
                          <div
                            className={cn("h-full rounded-full bg-primary transition-[width] duration-500", r.total == null && "w-1/3 animate-pulse motion-reduce:animate-none")}
                            style={r.total == null ? undefined : { width: `${pct}%` }}
                          />
                        </div>
                        <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                          {r.total == null ? t("stepsUnknown") : t("steps", { done: r.done, total: r.total })}
                        </span>
                      </div>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
          <Link
            href={`/app/${agencyId}/runs`}
            className="block border-t px-4 py-2 text-xs font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            {t("allRuns")}
          </Link>
        </>
      )}
    </aside>
  );
}
