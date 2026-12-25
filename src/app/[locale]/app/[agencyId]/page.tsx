import type { ReactNode } from "react";
import {
  ArrowRightIcon,
  CheckIcon,
  FileCheck2Icon,
  FileTextIcon,
  MessageCircleQuestionIcon,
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
  tone,
}: {
  tone: string;
  label: string;
  value: string;
  hint?: string;
  href?: string;
  testId?: string;
  icon: LucideIcon;
  used?: number;
}) {
  const body = (
    <div className="flex h-full flex-col gap-3 rounded-2xl border bg-card p-5 shadow-card transition-[border-color,box-shadow] duration-300 ease-out-expo hover:border-primary/50 hover:shadow-lift">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium text-muted-foreground">
          {label}
        </span>
        <span className={`flex size-10 items-center justify-center rounded-full ${tone}`}>
          <Icon className="size-5" aria-hidden />
        </span>
      </div>
      <span
        className="text-4xl font-extrabold leading-none tabular-nums"
        data-testid={testId}
        dir="ltr"
      >
        {value}
      </span>
      {used !== undefined && (
        <div
          className="h-2 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-label={label}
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
      className="group flex items-start gap-3 rounded-2xl border bg-card p-4 shadow-card transition-[border-color,box-shadow] duration-300 ease-out-expo hover:border-primary/50 hover:shadow-lift"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-muted text-foreground transition-colors duration-300 group-hover:bg-primary group-hover:text-primary-foreground">
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="flex flex-col gap-0.5">
        <span className="text-sm font-semibold">{title}</span>
        <span className="text-xs text-muted-foreground">{text}</span>
      </span>
    </Link>
  );
}

// The first letter of a client's name in a round chip, so rows are easy to tell apart at a glance.
function Initial({ name, tone }: { name: string; tone?: "warning" }) {
  return (
    <span
      aria-hidden
      className={
        "grid size-9 shrink-0 place-items-center rounded-full text-sm font-bold " +
        (tone === "warning"
          ? "bg-warning/15 text-warning"
          : "bg-muted text-foreground")
      }
    >
      {Array.from(name.trim())[0]?.toUpperCase() ?? "?"}
    </span>
  );
}

// An empty list says what will appear there and, where it can, offers the way to make it appear.
function Empty({
  icon: Icon,
  text,
  action,
}: {
  icon: LucideIcon;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card/40 px-5 py-8 text-center">
      <span className="grid size-11 place-items-center rounded-full bg-muted text-muted-foreground">
        <Icon className="size-5" aria-hidden />
      </span>
      <p className="max-w-[40ch] text-sm text-muted-foreground">{text}</p>
      {action}
    </div>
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
    { key: "client", done: counts.clients > 0, href: `${base}/projects/new` },
  ] as const;
  const doneCount = steps.filter((s) => s.done).length;
  const recent = reports.rows.slice(0, 5);

  return (
    <div className="flex flex-col gap-8 px-6 py-8">
      <section className="rise relative isolate overflow-hidden rounded-3xl border bg-card p-6 shadow-card sm:p-8">
        <span
          aria-hidden
          className="pointer-events-none absolute -top-56 -end-40 -z-10 size-[32rem] rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklab,var(--primary)_16%,transparent),transparent)]"
        />
        <PageHeader
          title={<span data-testid="agency-name">{membership.agency.name}</span>}
          description={t("subtitle")}
          actions={
            writer && (
              <>
                <Button variant="outline" size="lg" asChild>
                  <Link href={`${base}/projects/new`}>{t("newClient")}</Link>
                </Button>
                <Button size="lg" asChild data-testid="home-start">
                  <Link href={`${base}/projects`}>{t("startDeliverable")}</Link>
                </Button>
              </>
            )
          }
        />
      </section>

      <div className="rise grid gap-4 [--i:1] sm:grid-cols-2 lg:grid-cols-4">
        <Tile
          tone="bg-chart-2/15 text-chart-2"
          icon={UserRoundIcon}
          label={t("clients")}
          value={String(counts.clients)}
          href={`${base}/projects`}
          testId="count-clients"
        />
        <Tile
          tone="bg-chart-5/15 text-chart-5"
          icon={UsersIcon}
          label={t("members")}
          value={String(counts.members)}
          href={`${base}/team`}
          testId="count-members"
        />
        <Tile
          tone="bg-chart-1/15 text-chart-1"
          icon={GaugeIcon}
          used={e && e.runsLimit > 0 ? e.runsUsed / e.runsLimit : undefined}
          label={t("runsThisMonth")}
          value={e ? `${e.runsUsed} / ${e.runsLimit}` : "—"}
          hint={e ? (locale === "ar" ? e.planNameAr : e.planNameEn) : undefined}
          href={`${base}/billing`}
          testId="count-runs"
        />
        <Tile
          tone="bg-chart-3/15 text-chart-3"
          icon={FileCheck2Icon}
          label={t("ready")}
          value={String(reports.total)}
          href={`${base}/deliverables`}
          testId="count-ready"
        />
      </div>

      {writer && (
        <div
          className="rise grid gap-3 [--i:2] sm:grid-cols-2 lg:grid-cols-4"
          data-testid="home-quick"
        >
          <Quick
            href={`${base}/projects/new`}
            icon={PlusIcon}
            title={t("quickClientTitle")}
            text={t("quickClientText")}
          />
          <Quick
            href={`${base}/projects`}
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

      <div className="rise grid gap-6 [--i:3] lg:grid-cols-[1.6fr_1fr]">
        <div className="flex flex-col gap-6">
          <section className="flex flex-col gap-3" data-testid="home-waiting">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <MessageCircleQuestionIcon className="size-5 text-warning" aria-hidden />
              {t("waitingTitle")}
            </h2>
            {waiting.rows.length === 0 ? (
              <Empty icon={CheckIcon} text={t("waitingEmpty")} />
            ) : (
              <ul className="flex flex-col gap-2">
                {waiting.rows.slice(0, 5).map((r) => (
                  <li key={r.id}>
                    <Link
                      href={`${base}/runs/${r.id}`}
                      className="flex items-center gap-3 rounded-2xl border bg-card p-3 text-sm shadow-card transition-[border-color,box-shadow] duration-300 ease-out-expo hover:border-warning/50 hover:shadow-lift"
                    >
                      <Initial name={r.clientName} tone="warning" />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-semibold">{typeName(r.typeKey)}</span>
                        <bdi className="truncate text-xs text-muted-foreground">{r.clientName}</bdi>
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
              <Empty
                icon={FileTextIcon}
                text={t("latestEmpty")}
                action={
                  writer && (
                    <Button size="sm" asChild>
                      <Link href={`${base}/projects`}>{t("startDeliverable")}</Link>
                    </Button>
                  )
                }
              />
            ) : (
              <ul className="flex flex-col gap-2">
                {recent.map((r) => (
                  <li key={r.id}>
                    <Link
                      href={`${base}/runs/${r.id}/report`}
                      className="flex items-center gap-3 rounded-2xl border bg-card p-3 text-sm shadow-card transition-[border-color,box-shadow] duration-300 ease-out-expo hover:border-primary/50 hover:shadow-lift"
                    >
                      <Initial name={r.clientName} />
                      <span className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-semibold">{typeName(r.typeKey)}</span>
                        <bdi className="truncate text-xs text-muted-foreground">{r.clientName}</bdi>
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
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

        <section className="flex flex-col gap-4 self-start rounded-2xl border bg-card p-5 shadow-card">
          <div className="flex flex-col gap-2">
            <h2 className="text-lg font-bold">{t("gettingStarted")}</h2>
            <div className="flex items-center gap-3">
              <div
                className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
                role="progressbar"
                aria-label={t("gettingStarted")}
                aria-valuenow={doneCount}
                aria-valuemin={0}
                aria-valuemax={steps.length}
              >
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-700 ease-out-expo"
                  style={{ width: `${(doneCount / steps.length) * 100}%` }}
                />
              </div>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                {t("progress", { done: doneCount, total: steps.length })}
              </span>
            </div>
          </div>
          <ol className="flex flex-col gap-1" data-testid="checklist">
            {steps.map((s, i) => (
              <li
                key={s.key}
                data-done={s.done}
                className="flex items-center gap-3 rounded-xl p-2 text-sm"
              >
                <span
                  aria-hidden
                  className={
                    "grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold tabular-nums " +
                    (s.done
                      ? "bg-primary text-primary-foreground"
                      : "border-2 border-dashed border-border text-muted-foreground")
                  }
                >
                  {s.done ? <CheckIcon className="size-4" /> : i + 1}
                </span>
                {s.href && !s.done ? (
                  <Link
                    href={s.href}
                    className="flex flex-1 items-center justify-between gap-2 font-medium hover:text-chart-1"
                  >
                    {t(`step.${s.key}`)}
                    <ArrowRightIcon className="size-4 text-muted-foreground rtl:rotate-180" aria-hidden />
                  </Link>
                ) : (
                  <span className={s.done ? "text-muted-foreground" : ""}>
                    {t(`step.${s.key}`)}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
