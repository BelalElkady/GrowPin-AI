"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState } from "react";
import { OfficeSwitch, useOfficeOpen } from "@/components/office/office-switch";
import { OfficeView } from "@/components/office/office-view";
import { useRoleName } from "@/components/office/use-role-name";
import { useRouter } from "@/i18n/navigation";
import {
  buildFlow,
  defaultNode,
  NODE_H,
  NODE_W,
  type FlowNode,
  type FlowPlan,
} from "@/lib/runs/flow";
import { officeOf } from "@/lib/runs/office";
import { replayOf } from "@/lib/runs/replay";
import type { StepView } from "@/lib/runs/queries";
import { cn } from "@/lib/utils";
import { StatusIcon } from "./status-icon";
import { StepDetails } from "./step-details";
import { useStepLabel } from "./use-step-label";

const TONE: Record<string, string> = {
  completed: "border-success/50 bg-success/10",
  running: "border-primary bg-primary/10 glow-pulse",
  failed: "border-destructive/70 bg-destructive/10",
  incomplete: "border-destructive/70 bg-destructive/10",
  queued: "border-dashed bg-card",
  pending: "border-dashed bg-card text-muted-foreground",
  skipped: "bg-muted/50 text-muted-foreground",
  blocked: "border-warning/50 bg-warning/10",
  cancelled: "bg-muted/50 text-muted-foreground",
};

// The run as boxes and arrows. Click a box to see what that step did: its task, status, attempts,
// tokens, cost, error and output. The page refreshes while the run is active, so boxes change
// colour as the work moves along.
export function RunFlow({
  runId,
  runStatus,
  canEdit,
  flow: runFlow,
  plan,
  steps,
  team,
  reportHref,
}: {
  runId: string;
  runStatus: string;
  canEdit: boolean;
  flow: number;
  plan: FlowPlan;
  steps: StepView[];
  /** The project's team when the run started; null is everyone. */
  team: string[] | null;
  reportHref: string | null;
}) {
  const t = useTranslations("runs.detail");
  const tf = useTranslations("runs.detail.flow");
  const to = useTranslations("office");
  const roleName = useRoleName();
  const ts = useTranslations("runs.stepStatus");
  const format = useFormatter();
  const locale = useLocale();
  const rtl = locale === "ar";
  const flow = useMemo(
    () => buildFlow(plan, steps, { rtl }),
    [plan, steps, rtl],
  );
  const byKey = useMemo(() => {
    const map = new Map(steps.map((s) => [s.stepKey, s]));
    const batches = steps.filter((s) => s.stepKey.startsWith("cal:"));
    const total = (f: (s: StepView) => number) => batches.reduce((sum, s) => sum + f(s), 0);
    // The writing batches are one box, so its details add them up.
    if (batches.length)
      map.set("calendar", {
        ...batches[0],
        stepKey: "calendar",
        task: null,
        narrative: null,
        attempt: Math.max(...batches.map((s) => s.attempt)),
        tokensIn: total((s) => s.tokensIn),
        tokensOut: total((s) => s.tokensOut),
        costUsd: total((s) => s.costUsd),
        errorCode: batches.find((s) => s.errorCode)?.errorCode ?? null,
        data: batches.map((s) => s.data),
      });
    return map;
  }, [steps]);
  const [picked, setPicked] = useState<string | null>(null);
  const router = useRouter();
  const { open, setOpen, able } = useOfficeOpen();
  const office = useMemo(
    () => officeOf({ flow: runFlow, status: runStatus, plan, steps, hasReport: reportHref !== null }, team),
    [runFlow, runStatus, plan, steps, reportHref, team],
  );
  const replay = useMemo(
    () => replayOf({ flow: runFlow, status: runStatus, plan, steps, hasReport: reportHref !== null }),
    [runFlow, runStatus, plan, steps, reportHref],
  );
  // A person in the office stands for the step they are on now, which moves on with the run.
  const [person, setPerson] = useState<string | null>(null);
  const chosen = open ? office.people.find((p) => p.id === person) : undefined;
  const wanted = chosen ? chosen.node : picked;
  const selectedKey =
    wanted && flow.nodes.some((n) => n.key === wanted)
      ? wanted
      : chosen
        ? null
        : defaultNode(flow.nodes);
  const pickPerson = (id: string) => {
    if (id === "board") {
      if (reportHref) router.push(reportHref);
      return;
    }
    setPerson(id);
    if (office.people.find((p) => p.id === id)?.mood === "asking")
      document.getElementById("run-questions-section")?.scrollIntoView();
  };
  const selected = flow.nodes.find((n) => n.key === selectedKey) ?? null;
  const step = selectedKey ? byKey.get(selectedKey) : undefined;
  const scroller = useRef<HTMLDivElement>(null);

  // A diagram that starts at the reading side: in Arabic that is the far end of the scroll area.
  useEffect(() => {
    const el = scroller.current;
    if (el && rtl) el.scrollLeft = el.scrollWidth;
  }, [rtl, flow.width, open]);

  const name = useStepLabel({ flow: runFlow, managers: plan?.managers });
  const label = (n: FlowNode) => name(n.key).full;
  const status = (s: string) =>
    s === "pending" ? tf("pending") : ts.has(s) ? ts(s) : s;
  return (
    <div className="flex flex-col gap-4" data-testid="flow">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{open ? to("hint") : tf("hint")}</p>
        {able && <OfficeSwitch open={open} onChange={setOpen} close={to("showDiagram")} />}
      </div>
      {open ? (
        <OfficeView office={office} replay={replay} team={team} selected={person} onPick={pickPerson} onFail={() => setOpen(false)} slowHint={to("slowDiagram")} />
      ) : (
      <div
        ref={scroller}
        dir="ltr"
        className="overflow-x-auto rounded-2xl border bg-card bg-[radial-gradient(color-mix(in_oklab,var(--foreground)_9%,transparent)_1px,transparent_1px)] bg-size-[18px_18px] p-1 shadow-card"
        data-testid="flow-canvas"
      >
        <div
          className="relative"
          style={{ width: flow.width, height: flow.height }}
        >
          <svg
            width={flow.width}
            height={flow.height}
            className="absolute start-0 top-0"
            aria-hidden
          >
            <defs>
              <marker
                id="flow-arrow"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto"
              >
                <path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke" />
              </marker>
            </defs>
            {flow.edges.map((e) => {
              const done =
                flow.nodes.find((n) => n.key === e.from)?.status ===
                "completed";
              return (
                <path
                  key={`${e.from}>${e.to}`}
                  d={e.path}
                  fill="none"
                  strokeWidth={2}
                  strokeDasharray={done ? undefined : "5 4"}
                  className={
                    done
                      ? "stroke-success/70"
                      : "stroke-muted-foreground/50"
                  }
                  markerEnd="url(#flow-arrow)"
                />
              );
            })}
          </svg>
          {flow.nodes.map((n) => {
            const s = byKey.get(n.key);
            return (
              <button
                key={n.key}
                type="button"
                data-testid={`flow-node-${n.key}`}
                data-status={n.status}
                aria-pressed={n.key === selectedKey}
                onClick={() => setPicked(n.key)}
                style={{
                  transform: `translate(${n.x}px, ${n.y}px)`,
                  width: NODE_W,
                  height: NODE_H,
                }}
                className={cn(
                  "absolute start-0 top-0 rounded-xl border px-3 text-start shadow-card transition-[box-shadow,border-color] duration-300 ease-out-expo hover:shadow-lift focus-visible:outline-2 focus-visible:outline-ring",
                  TONE[n.status] ?? TONE.pending,
                  n.key === selectedKey && "ring-2 ring-primary",
                )}
              >
                <span
                  dir={rtl ? "rtl" : "ltr"}
                  className="flex h-full w-full flex-col justify-center gap-0.5"
                >
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    <StatusIcon status={n.status} />
                    <span className="truncate" title={label(n)}>{name(n.key).by ?? name(n.key).work}</span>
                  </span>
                  <span className="truncate text-xs text-muted-foreground first-letter:capitalize">
                    {name(n.key).by && name(n.key).work ? `${name(n.key).work} · ` : ""}
                    {status(n.status)}
                    {s && s.attempt > 1
                      ? ` · ${t("attempts", { count: s.attempt })}`
                      : ""}
                    {/* A manager's box says what it does; its cost is in the details. */}
                    {s && s.costUsd > 0 && !(name(n.key).by && name(n.key).work)
                      ? ` · ${format.number(s.costUsd, { style: "currency", currency: "USD", maximumFractionDigits: 4 })}`
                      : ""}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      )}

      {chosen && !chosen.node && (
        <p className="rounded-2xl border bg-card p-5 text-sm shadow-card" data-testid="office-not-in-run">
          {to("notInRun", { name: roleName(chosen.id) })}
        </p>
      )}
      {selected && (
        <StepDetails
          runId={runId}
          runStatus={runStatus}
          canEdit={canEdit}
          runFlow={runFlow}
          flow={flow}
          plan={plan}
          selected={selected}
          step={step}
        />
      )}
    </div>
  );
}
