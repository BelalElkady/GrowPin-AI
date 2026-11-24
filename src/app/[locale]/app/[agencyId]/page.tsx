import {
  ArrowRightIcon,
  CheckCircle2Icon,
  CircleIcon,
  FileCheck2Icon,
  GaugeIcon,
  PaletteIcon,
  PlusIcon,
  UserPlusIcon,
  UserRoundIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";
import {
  getFormatter,
  getTranslations,
  setRequestLocale,
} from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { RunStatusBadge } from "@/components/runs/run-status-badge";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { canWrite } from "@/lib/agency/permissions";
import { getAgencyCounts, getMembership } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { getEntitlements } from "@/lib/plans/queries";
import {
  listDeliverableTypes,
  listReports,
  listRuns,
} from "@/lib/runs/queries";

// A figure with an icon, optionally a bar showing how much of an allowance is used.
function Tile({
  label,
  value,
  hint,
  href,
  testId,
  icon: Icon,
  used,
}: {
  label: string;
  value: string;
  hint?: string;
  href?: string;
  testId?: string;
  icon: LucideIcon;
  used?: number;
}) {
  const body = (
    <div className="flex h-full flex-col gap-3 rounded-2xl border bg-card p-5 shadow-sm transition-colors hover:border-primary/60">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium text-muted-foreground">
          {label}
        </span>
        <span className="flex size-9 items-center justify-center rounded-xl bg-primary/15 text-chart-1">
          <Icon className="size-5" aria-hidden />
        </span>
      </div>
      <span
        className="text-4xl font-extrabold leading-none"
        data-testid={testId}
        dir="ltr"
      >
        {value}
      </span>
      {used !== undefined && (
        <div
          className="h-2 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuenow={Math.round(used * 100)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className={
              "h-full rounded-full " +
              (used >= 0.9 ? "bg-destructive" : "bg-primary")
            }
            style={{ width: `${Math.round(Math.min(1, used) * 100)}%` }}
          />
        </div>
      )}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

function Quick({
  href,
  icon: Icon,
  title,
  text,
}: {
  href: string;
  icon: LucideIcon;
  title: string;
  text: string;
}) {
  return (
    <Link
      href={href}
      className="group flex items-start gap-3 rounded-2xl border bg-card p-4 transition-colors hover:border-primary/60"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground group-hover:bg-primary group-hover:text-primary-foreground">
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-semibold">{title}</span>
        <span className="text-xs text-muted-foreground">{text}</span>
      </span>
    </Link>
  );
}

export default async function AgencyHomePage({
  params,
}: {
  params: Promise<{ locale: string; agencyId: string }>;
}) {
  const { locale: rawLocale, agencyId } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  // The layout renders the no-access panel for non-members, but pages are not guaranteed to be
  // gated by it, so check here too.
  const membership = await getMembership(agencyId);
  if (!membership) return null;
  const empty = {
    status: null,
    clientId: null,
    typeKey: null,
    page: 1,
  } as const;
  const [t, format, counts, e, reports, waiting, types] = await Promise.all([
    getTranslations("agencyHome"),
    getFormatter(),
    getAgencyCounts(agencyId),
    getEntitlements(agencyId),
    listReports(agencyId, 1),
    listRuns(agencyId, { ...empty, status: "waiting_for_input" }),
    listDeliverableTypes(false),
  ]);
  const base = `/app/${agencyId}`;
  const writer = canWrite(membership.role);
  const typeName = (key: string) => {
    const d = types.find((x) => x.key === key);
    return d ? (locale === "ar" ? d.nameAr : d.nameEn) : key;
  };
  const steps = [
    { key: "created", done: true, href: null },
    { key: "invite", done: counts.members > 1, href: `${base}/team` },
    { key: "client", done: counts.clients > 0, href: `${base}/clients/new` },
  ] as const;
  const recent = reports.rows.slice(0, 5);

  return (
    <div className="flex flex-col gap-8 px-6 py-8">
      <PageHeader
        title={<span data-testid="agency-name">{membership.agency.name}</span>}
        description={t("subtitle")}
        actions={
          writer && (
            <>
              <Button variant="outline" asChild>
                <Link href={`${base}/clients/new`}>{t("newClient")}</Link>
              </Button>
              <Button asChild data-testid="home-start">
                <Link href={`${base}/clients`}>{t("startDeliverable")}</Link>
              </Button>
            </>
          )
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Tile
          icon={UserRoundIcon}
          label={t("clients")}
          value={String(counts.clients)}
          href={`${base}/clients`}
          testId="count-clients"
        />
        <Tile
          icon={UsersIcon}
          label={t("members")}
          value={String(counts.members)}
          href={`${base}/team`}
          testId="count-members"
        />
        <Tile
          icon={GaugeIcon}
          used={e && e.runsLimit > 0 ? e.runsUsed / e.runsLimit : undefined}
          label={t("runsThisMonth")}
          value={e ? `${e.runsUsed} / ${e.runsLimit}` : "—"}
          hint={e ? (locale === "ar" ? e.planNameAr : e.planNameEn) : undefined}
          href={`${base}/billing`}
          testId="count-runs"
        />
        <Tile
          icon={FileCheck2Icon}
          label={t("ready")}
          value={String(reports.total)}
          href={`${base}/deliverables`}
          testId="count-ready"
        />
      </div>

      {writer && (
        <div
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          data-testid="home-quick"
        >
          <Quick
            href={`${base}/clients/new`}
            icon={PlusIcon}
            title={t("quickClientTitle")}
            text={t("quickClientText")}
          />
          <Quick
            href={`${base}/clients`}
            icon={FileCheck2Icon}
            title={t("quickRunTitle")}
            text={t("quickRunText")}
          />
          <Quick
            href={`${base}/brand-kit`}
            icon={PaletteIcon}
            title={t("quickBrandTitle")}
            text={t("quickBrandText")}
          />
          <Quick
            href={`${base}/team`}
            icon={UserPlusIcon}
            title={t("quickTeamTitle")}
            text={t("quickTeamText")}
          />
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div className="flex flex-col gap-6">
          <section className="flex flex-col gap-3" data-testid="home-waiting">
            <h2 className="text-lg font-bold">{t("waitingTitle")}</h2>
            {waiting.rows.length === 0 ? (
              <p className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
                {t("waitingEmpty")}
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {waiting.rows.slice(0, 5).map((r) => (
                  <li key={r.id}>
                    <Link
                      href={`${base}/runs/${r.id}`}
                      className="flex items-center justify-between gap-3 rounded-xl border bg-card p-3 text-sm transition-colors hover:border-primary/60"
                    >
                      <span className="font-medium">
                        {typeName(r.typeKey)}{" "}
                        <span className="text-muted-foreground">
                          · <bdi>{r.clientName}</bdi>
                        </span>
                      </span>
                      <RunStatusBadge status={r.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="flex flex-col gap-3" data-testid="home-latest">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-bold">{t("latestTitle")}</h2>
              {recent.length > 0 && (
                <Link
                  href={`${base}/deliverables`}
                  className="flex items-center gap-1 text-sm underline-offset-4 hover:underline"
                >
                  {t("viewAll")}
                  <ArrowRightIcon
                    className="size-4 rtl:rotate-180"
                    aria-hidden
                  />
                </Link>
              )}
            </div>
            {recent.length === 0 ? (
              <p className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">
                {t("latestEmpty")}
              </p>
            ) : (
              <ul className="flex flex-col gap-2">
                {recent.map((r) => (
                  <li key={r.id}>
                    <Link
                      href={`${base}/runs/${r.id}/report`}
                      className="flex items-center justify-between gap-3 rounded-xl border bg-card p-3 text-sm transition-colors hover:border-primary/60"
                    >
                      <span className="font-medium">
                        {typeName(r.typeKey)}{" "}
                        <span className="text-muted-foreground">
                          · <bdi>{r.clientName}</bdi>
                        </span>
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {r.finishedAt
                          ? format.dateTime(new Date(r.finishedAt), {
                              dateStyle: "medium",
                            })
                          : ""}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        <section className="flex flex-col gap-3 self-start rounded-xl border bg-card p-5">
          <h2 className="text-lg font-bold">{t("gettingStarted")}</h2>
          <ul className="flex flex-col gap-3" data-testid="checklist">
            {steps.map((s) => (
              <li
                key={s.key}
                data-done={s.done}
                className="flex items-center gap-2 text-sm"
              >
                {s.done ? (
                  <CheckCircle2Icon
                    className="size-5 shrink-0 text-chart-1"
                    aria-hidden
                  />
                ) : (
                  <CircleIcon
                    className="size-5 shrink-0 text-muted-foreground"
                    aria-hidden
                  />
                )}
                {s.href && !s.done ? (
                  <Link href={s.href} className="underline underline-offset-4">
                    {t(`step.${s.key}`)}
                  </Link>
                ) : (
                  <span className={s.done ? "text-muted-foreground" : ""}>
                    {t(`step.${s.key}`)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
