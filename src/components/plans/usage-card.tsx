import { useFormatter, useLocale, useTranslations } from "next-intl";
import { usageRatio } from "@/lib/plans/usage";
import type { Entitlements } from "@/lib/plans/queries";

function Meter({ label, used, limit, testId }: { label: string; used: number; limit: number; testId: string }) {
  const ratio = usageRatio(used, limit);
  return (
    <div className="flex flex-col gap-1.5" data-testid={testId}>
      <div className="flex items-baseline justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className="text-muted-foreground" data-testid={`${testId}-numbers`} dir="ltr">
          {used} / {limit}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={used} aria-valuemin={0} aria-valuemax={limit} aria-label={label}>
        <div className={ratio >= 1 ? "h-full bg-destructive" : "h-full bg-primary"} style={{ width: `${Math.round(ratio * 100)}%` }} />
      </div>
    </div>
  );
}

// The agency's plan and what it has used. There is no payment yet: changing plan means contacting us.
export function UsageCard({ e }: { e: Entitlements }) {
  const t = useTranslations("plans");
  const locale = useLocale();
  const format = useFormatter();
  const date = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "medium" });
  const name = locale === "ar" ? e.planNameAr : e.planNameEn;
  return (
    <div className="flex max-w-xl flex-col gap-6" data-testid="usage-card">
      <div className="flex flex-col gap-1">
        <p className="text-sm text-muted-foreground">{t("currentPlan")}</p>
        <p className="text-xl font-semibold" data-testid="plan-name">{name}</p>
        <p className="text-sm text-muted-foreground" data-testid="plan-note">
          {e.source === "trial" && t("trialUntil", { date: date(e.trialEndsAt) })}
          {e.source === "none" && t("trialEnded", { date: date(e.trialEndsAt) })}
          {e.source === "grant" && t("period", { start: date(e.periodStart), end: date(e.periodEnd) })}
        </p>
      </div>
      <Meter label={e.source === "grant" ? t("runsMonth") : t("runsTrial")} used={e.runsUsed} limit={e.runsLimit} testId="meter-runs" />
      <Meter label={t("clients")} used={e.clientsUsed} limit={e.clientsLimit} testId="meter-clients" />
      <Meter label={t("seats")} used={e.seatsUsed} limit={e.seatsLimit} testId="meter-seats" />
      <p className="text-sm text-muted-foreground">{t("concurrent", { count: e.concurrentLimit })}</p>
      <p className="rounded-lg border p-3 text-sm" data-testid="plan-contact">{t("contact")}</p>
    </div>
  );
}
