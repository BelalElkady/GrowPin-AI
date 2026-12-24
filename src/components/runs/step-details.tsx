"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/routing";
import { rerunFromAction } from "@/lib/runs/actions";
import { canRerunFrom, unfinishedBefore, type Flow, type FlowNode, type FlowPlan } from "@/lib/runs/flow";
import type { StepView } from "@/lib/runs/queries";
import { StatusIcon } from "./status-icon";
import { useStepLabel } from "./use-step-label";

const FINISHED = [
  "completed",
  "failed",
  "cancelled",
  "needs_revision",
  "blocked",
];

// What one step did: its task, status, attempts, tokens, cost, error and output, and a re-run from it.
// Shown under the diagram and under the office.
export function StepDetails({
  runId,
  runStatus,
  canEdit,
  runFlow,
  flow,
  plan,
  selected,
  step,
}: {
  runId: string;
  runStatus: string;
  canEdit: boolean;
  runFlow: number;
  flow: Flow;
  plan: FlowPlan;
  selected: FlowNode;
  step: StepView | undefined;
}) {
  const t = useTranslations("runs.detail");
  const tf = useTranslations("runs.detail.flow");
  const ta = useTranslations("runs.agents");
  const ts = useTranslations("runs.stepStatus");
  const te = useTranslations("errors");
  const format = useFormatter();
  const locale = useLocale();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const name = useStepLabel({ flow: runFlow, managers: plan?.managers });
  const label = (n: FlowNode) => name(n.key).full;
  const status = (s: string) => (s === "pending" ? tf("pending") : ts.has(s) ? ts(s) : s);
  const dependsOn = (plan?.steps ?? []).find((p) => selected.agent && p.agent === selected.agent)?.depends_on ?? [];
  const taskText = step?.task ?? null;
  // A step can only be re-run from when everything before it finished successfully.
  const blockedBy = unfinishedBefore(selected.key, flow);

  return (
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
  );
}
