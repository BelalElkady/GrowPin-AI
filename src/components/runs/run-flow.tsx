"use client";

import {
  CheckCircle2Icon,
  CircleDashedIcon,
  Loader2Icon,
  MinusCircleIcon,
  XCircleIcon,
} from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/routing";
import { rerunFromAction } from "@/lib/runs/actions";
import {
  buildFlow,
  canRerunFrom,
  defaultNode,
  unfinishedBefore,
  NODE_H,
  NODE_W,
  type FlowNode,
  type FlowPlan,
} from "@/lib/runs/flow";
import type { StepView } from "@/lib/runs/queries";
import { cn } from "@/lib/utils";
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

function StatusIcon({ status }: { status: string }) {
  const c = "size-4 shrink-0";
  if (status === "completed")
    return (
      <CheckCircle2Icon
        className={cn(c, "text-success")}
        aria-hidden
      />
    );
  if (status === "running")
    return (
      <Loader2Icon
        className={cn(c, "text-chart-1 motion-safe:animate-spin")}
        aria-hidden
      />
    );
  if (status === "failed" || status === "incomplete")
    return <XCircleIcon className={cn(c, "text-destructive")} aria-hidden />;
  if (status === "skipped" || status === "cancelled" || status === "blocked")
    return (
      <MinusCircleIcon className={cn(c, "text-muted-foreground")} aria-hidden />
    );
  return (
    <CircleDashedIcon className={cn(c, "text-muted-foreground")} aria-hidden />
  );
}

// The run as boxes and arrows. Click a box to see what that step did: its task, status, attempts,
// tokens, cost, error and output. The page refreshes while the run is active, so boxes change
// colour as the work moves along.
const FINISHED = [
  "completed",
  "failed",
  "cancelled",
  "needs_revision",
  "blocked",
];

export function RunFlow({
  runId,
  runStatus,
  canEdit,
  flow: runFlow,
  plan,
  steps,
}: {
  runId: string;
  runStatus: string;
  canEdit: boolean;
  flow: number;
  plan: FlowPlan;
  steps: StepView[];
}) {
  const t = useTranslations("runs.detail");
  const tf = useTranslations("runs.detail.flow");
  const ta = useTranslations("runs.agents");
  const ts = useTranslations("runs.stepStatus");
  const format = useFormatter();
  const locale = useLocale();
  const rtl = locale === "ar";
  const te = useTranslations("errors");
  const [confirming, setConfirming] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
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
  const selectedKey =
    picked && flow.nodes.some((n) => n.key === picked)
      ? picked
      : defaultNode(flow.nodes);
  const selected = flow.nodes.find((n) => n.key === selectedKey) ?? null;
  const step = selectedKey ? byKey.get(selectedKey) : undefined;
  const scroller = useRef<HTMLDivElement>(null);

  // A diagram that starts at the reading side: in Arabic that is the far end of the scroll area.
  useEffect(() => {
    const el = scroller.current;
    if (el && rtl) el.scrollLeft = el.scrollWidth;
  }, [rtl, flow.width]);

  const name = useStepLabel({ flow: runFlow, managers: plan?.managers });
  const label = (n: FlowNode) => name(n.key).full;
  const status = (s: string) =>
    s === "pending" ? tf("pending") : ts.has(s) ? ts(s) : s;
  const dependsOn =
    (plan?.steps ?? []).find(
      (p) => selected?.agent && p.agent === selected.agent,
    )?.depends_on ?? [];
  const taskText = step?.task ?? null;
  // A step can only be re-run from when everything before it finished successfully.
  const blockedBy = selected ? unfinishedBefore(selected.key, flow) : [];

  return (
    <div className="flex flex-col gap-4" data-testid="flow">
      <p className="text-sm text-muted-foreground">{tf("hint")}</p>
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

      {selected && (
        <section
          className="flex flex-col gap-3 rounded-2xl border bg-card p-5 shadow-card"
          data-testid="flow-details"
          data-step={selected.key}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-lg font-bold">
              <StatusIcon status={selected.status} />
              {label(selected)}
            </h3>
            <span
              className="text-sm text-muted-foreground"
              data-testid="flow-details-status"
            >
              {status(selected.status)}
              {step
                ? ` · ${t("attempts", { count: step.attempt })} · ${t("tokens", { in: step.tokensIn, out: step.tokensOut })} · ${format.number(step.costUsd, { style: "currency", currency: "USD", maximumFractionDigits: 4 })}`
                : ""}
            </span>
          </div>
          {taskText && (
            <div>
              <h4 className="text-sm font-semibold">{tf("task")}</h4>
              <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                {taskText}
              </p>
            </div>
          )}
          {dependsOn.length > 0 && (
            <p className="text-sm text-muted-foreground">
              {tf("dependsOn")}{" "}
              {dependsOn.map((d) => (ta.has(d) ? ta(d) : d)).join(", ")}
            </p>
          )}
          {step?.errorCode && (
            <p
              className="text-sm text-destructive"
              data-testid="flow-details-error"
            >
              {t("error", { code: step.errorCode })}
            </p>
          )}
          {!step && (
            <p className="text-sm text-muted-foreground">{tf("notStarted")}</p>
          )}
          {step?.narrative && (
            <div>
              <h4 className="text-sm font-semibold">{t("output")}</h4>
              <p
                className="whitespace-pre-wrap text-sm"
                data-testid="flow-details-narrative"
              >
                {step.narrative}
              </p>
            </div>
          )}
          {canEdit && FINISHED.includes(runStatus) && canRerunFrom(selected.key) && (
            <div
              className="flex flex-col gap-2 border-t pt-3"
              data-testid="flow-rerun"
            >
              {blockedBy.length > 0 ? (
                <p
                  className="text-sm text-muted-foreground"
                  data-testid="flow-rerun-blocked"
                >
                  {tf("rerunBlocked")}{" "}
                  {blockedBy
                    .map((k) => label(flow.nodes.find((n) => n.key === k)!))
                    .join(", ")}
                </p>
              ) : confirming === selected.key ? (
                <>
                  <p className="text-sm" data-testid="flow-rerun-warning">
                    {selected.key === "plan"
                      ? tf("rerunPlanWarning")
                      : selected.kind === "brief"
                      ? tf("rerunBriefWarning")
                      : selected.kind === "spec"
                        ? tf("rerunSpecWarning")
                        : tf("rerunLaterWarning")}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      disabled={pending}
                      data-testid="flow-rerun-confirm"
                      onClick={() =>
                        startTransition(async () => {
                          const res = await rerunFromAction(
                            locale as Locale,
                            runId,
                            selected.key,
                          );
                          setConfirming(null);
                          if (!res.ok) toast.error(te(res.error));
                        })
                      }
                    >
                      {tf("rerunConfirm")}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={pending}
                      onClick={() => setConfirming(null)}
                    >
                      {tf("rerunCancel")}
                    </Button>
                  </div>
                </>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  className="self-start"
                  data-testid="flow-rerun-open"
                  onClick={() => setConfirming(selected.key)}
                >
                  {tf("rerun")}
                </Button>
              )}
            </div>
          )}
          {step?.data != null && (
            <details className="text-sm">
              <summary className="cursor-pointer text-muted-foreground">
                {tf("data")}
              </summary>
              <pre
                dir="ltr"
                className="mt-2 max-h-80 overflow-auto rounded-xl bg-muted p-3 text-xs"
              >
                {JSON.stringify(step.data, null, 2)}
              </pre>
            </details>
          )}
        </section>
      )}
    </div>
  );
}
