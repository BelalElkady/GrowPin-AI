import { Figures } from "@/components/reports/bidi";
import { textDirection } from "@/lib/i18n/direction";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { isManager, managerKey } from "@/lib/runs/departments";
import { ACTIVE_RUN_STATUSES, type RunDetail as Detail } from "@/lib/runs/queries";
import { AutoRefresh } from "./auto-refresh";
import { CancelRunButton } from "./cancel-run-button";
import { RetryRunButton } from "./retry-run-button";
import { ClarificationForm } from "./clarification-form";
import { RunStatusBadge } from "./run-status-badge";
import { RunFlow } from "./run-flow";
import { StepList } from "./step-list";

function Section({ title, children, testId, id }: { title: string; children: React.ReactNode; testId?: string; id?: string }) {
  return (
    <section id={id} className="flex scroll-mt-6 flex-col gap-2" data-testid={testId}>
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

// The run page: everything is readable by anyone who can access the client; the answer form and
// the cancel button appear only for editors.
export function RunDetail({ run, agencyId, canEdit }: { run: Detail; agencyId: string; canEdit: boolean }) {
  const t = useTranslations("runs.detail");
  const tq = useTranslations("runs.verdict");
  const ta = useTranslations("runs.agents");
  const tl = useTranslations("runs.languages");
  const locale = useLocale();
  const format = useFormatter();
  const active = ACTIVE_RUN_STATUSES.includes(run.status);

  return (
    <div className="flex flex-col gap-8 px-6 py-8">
      <AutoRefresh active={active} />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <Link href={`/app/${agencyId}/projects/${run.clientId}`} className="text-sm text-muted-foreground underline underline-offset-4">
            <bdi>{run.clientName}</bdi>
          </Link>
          <h1 className="text-2xl font-extrabold ltr:tracking-tight sm:text-3xl">{locale === "ar" ? run.typeName.ar : run.typeName.en}</h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <RunStatusBadge status={run.status} testId="run-status" />
            <span>{tl(run.language === "ar" ? "ar" : "en")}</span>
            <span data-testid="run-cost">
              {t("cost", { cost: format.number(run.costUsd, { style: "currency", currency: "USD", maximumFractionDigits: 4 }) })}
            </span>
            <span>{format.dateTime(new Date(run.createdAt), { dateStyle: "medium", timeStyle: "short" })}</span>
          </div>
          {run.status === "queued" && <p className="text-sm text-muted-foreground">{t("queuedNote")}</p>}
          {run.status === "waiting_for_input" && canEdit && run.questions.length > 0 && (
            <a
              href="#run-questions-section"
              data-testid="run-jump-questions"
              className="inline-flex w-fit items-center gap-1.5 rounded-full bg-warning/12 px-3 py-1 text-sm font-semibold text-warning ring-1 ring-warning/35 ring-inset transition-colors hover:bg-warning/20"
            >
              {t("jumpToQuestions")}
            </a>
          )}
          {run.errorCode && (
            <p className="text-sm text-destructive" data-testid="run-error">
              {t.has(`errors.${run.errorCode}`) ? t(`errors.${run.errorCode}`) : t("error", { code: run.errorCode })}
            </p>
          )}
        </div>
        {canEdit && active && <CancelRunButton runId={run.id} />}
        {canEdit && run.status === "failed" && <RetryRunButton runId={run.id} />}
        {run.result && (
          <Link
            href={`/app/${agencyId}/runs/${run.id}/report`}
            className={buttonVariants({ size: "lg" })}
            data-testid="run-open-report"
          >
            {t("openReport")}
          </Link>
        )}
      </div>

      {run.brief && (
        <Section title={t("brief")}>
          <p className="align-page whitespace-pre-wrap text-sm" dir={textDirection(run.brief)}>
            <Figures text={run.brief} />
          </p>
        </Section>
      )}

      {run.plan?.steps && (
        <Section title={t("plan")} testId="run-plan">
          {run.plan.objective && (
            <p className="align-page text-sm" dir={textDirection(run.plan.objective)}>
              <Figures text={run.plan.objective} />
            </p>
          )}
          <ul className="flex flex-wrap gap-1.5" data-testid="run-plan-agents">
            {run.plan.managers?.filter(isManager).map((m) => (
              <li key={m} className="rounded-full border border-primary bg-primary/8 px-2.5 py-0.5 text-xs font-semibold">
                {ta(managerKey(m))}
              </li>
            ))}
            {run.plan.steps.map((s) => (
              <li key={s.agent} className="rounded-full border bg-muted/50 px-2.5 py-0.5 text-xs font-medium">
                {ta.has(s.agent) ? ta(s.agent) : s.agent}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">{t("planHint")}</p>
        </Section>
      )}

      <Section title={t("flow.title")} testId="run-flow-section">
        <RunFlow runId={run.id} runStatus={run.status} canEdit={canEdit} flow={run.flow} plan={run.plan} steps={run.steps} team={run.team} reportHref={run.result ? `/app/${agencyId}/runs/${run.id}/report` : null} />
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer text-muted-foreground">{t("flow.list")}</summary>
          <div className="mt-3">
            <StepList steps={run.steps} flow={run.flow} managers={run.plan?.managers} />
          </div>
        </details>
      </Section>

      {run.questions.length > 0 && (
        <Section title={t("questions")} testId="run-questions" id="run-questions-section">
          {run.status === "waiting_for_input" && canEdit ? (
            <ClarificationForm runId={run.id} questions={run.questions} />
          ) : (
            <ul className="flex flex-col gap-2 text-sm" data-testid="run-answers">
              {run.questions.map((q, i) => (
                <li key={i} className="flex flex-col">
                  <bdi className="font-medium">{q}</bdi>
                  <span className="whitespace-pre-wrap text-muted-foreground">{run.answers[i] ?? t("noAnswer")}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}

      {run.qaVerdict && (
        <Section title={t("qa")}>
          <p className="text-sm">
            <span data-testid="run-qa-verdict">{tq(run.qaVerdict)}</span>
            {run.revisionCount > 0 && ` · ${t("revised")}`}
          </p>
          {run.qaIssues.length > 0 && (
            <ul className="list-disc ps-5 text-sm text-muted-foreground">
              {run.qaIssues.map((i, n) => (
                <li key={n}>
                  [{i.severity}] {i.location}: {i.problem}
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}
    </div>
  );
}
