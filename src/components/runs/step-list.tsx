import { useFormatter, useTranslations } from "next-intl";
import type { StepView } from "@/lib/runs/queries";

function stepLabel(t: ReturnType<typeof useTranslations>, ta: ReturnType<typeof useTranslations>, s: StepView): string {
  if (s.stepKey.startsWith("spec:")) return ta.has(s.stepKey.slice(5)) ? ta(s.stepKey.slice(5)) : s.stepKey.slice(5);
  if (s.stepKey === "check:account") return t("steps.accountCheck");
  if (s.stepKey.startsWith("cal:")) return t("steps.calendarBatch", { n: s.stepKey.slice(4) });
  return t(`steps.${s.stepKey}`);
}

// Every step with its status, attempts, tokens, cost and error; outputs fold away.
export function StepList({ steps }: { steps: StepView[] }) {
  const t = useTranslations("runs.detail");
  const ta = useTranslations("runs.agents");
  const ts = useTranslations("runs.stepStatus");
  const format = useFormatter();
  if (!steps.length) return <p className="text-sm text-muted-foreground">{t("noSteps")}</p>;
  return (
    <ul className="flex flex-col gap-2">
      {steps.map((s) => (
        <li key={s.id} data-testid={`step-${s.stepKey}`} className="flex flex-col gap-1 rounded-xl border bg-card p-3 shadow-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium">{stepLabel(t, ta, s)}</span>
            <span className="text-xs text-muted-foreground">
              {ts.has(s.status) ? ts(s.status) : s.status}
              {` · ${t("attempts", { count: s.attempt })}`}
              {` · ${t("tokens", { in: s.tokensIn, out: s.tokensOut })}`}
              {` · ${format.number(s.costUsd, { style: "currency", currency: "USD", maximumFractionDigits: 4 })}`}
            </span>
          </div>
          {s.errorCode && (
            <p className="text-xs text-destructive" data-testid={`step-error-${s.stepKey}`}>
              {t("error", { code: s.errorCode })}
            </p>
          )}
          {(s.narrative || s.data != null) && (
            <details className="text-sm">
              <summary className="cursor-pointer text-muted-foreground">{t("output")}</summary>
              {s.narrative && <p className="mt-2 whitespace-pre-wrap">{s.narrative}</p>}
              {s.data != null && (
                <pre dir="ltr" className="mt-2 max-h-80 overflow-auto rounded bg-muted p-2 text-xs">
                  {JSON.stringify(s.data, null, 2)}
                </pre>
              )}
            </details>
          )}
        </li>
      ))}
    </ul>
  );
}
