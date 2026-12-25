import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import type { AccountCheck } from "@/lib/reports/account-check";
import { Bidi, Figures } from "./bidi";
import type { Audience } from "./origin-tag";

// A skip is explained to the agency only; these two can be fixed on the client page.
const FIXABLE = new Set(["no_account", "expired"]);

/**
 * What an account check read from the client's Instagram account or Facebook Page, above the posts it
 * shaped, or in a plan. `named` puts the platform before a skip, for a report with several accounts. It has no "use client" on purpose: like the rest of the report body it renders in the report's
 * language and direction. `clientHref` is the client page, already locale-prefixed, for the skip's link.
 */
export function AccountCheckSection({ check, audience, clientHref, named = false }: { check: AccountCheck; audience: Audience; clientHref?: string; named?: boolean }) {
  const t = useTranslations("reports.accountCheck");
  const format = useFormatter();

  if (check.status === "skipped") {
    // The client never sees that a check was skipped.
    if (audience === "client" || !check.reason) return null;
    return (
      <section className="flex flex-col gap-1 rounded-lg border border-dashed p-3 text-sm text-muted-foreground" data-testid="report-account-check" data-platform={check.platform} data-status="skipped">
        <p data-testid="report-account-check-skipped" data-reason={check.reason}>
          {named && `${t(`platform.${check.platform}`)}: `}
          {t(`skipped.${check.reason}`)}
          {clientHref && FIXABLE.has(check.reason) && (
            <>
              {" "}
              <Link href={clientHref} className="underline underline-offset-4" data-testid="report-account-check-link">
                {t("connectLink")}
              </Link>
            </>
          )}
        </p>
      </section>
    );
  }

  return (
    <section className="panel flex flex-col gap-3" data-testid="report-account-check" data-platform={check.platform} data-status="checked">
      <div className="panel-title flex flex-wrap items-center gap-2">
        <h2>{t("title")}</h2>
        <span
          className="inline-block rounded-md bg-emerald-500/15 px-1.5 py-0.5 font-sans text-xs font-semibold text-emerald-800 dark:text-emerald-300"
          data-testid="report-account-check-origin"
        >
          {t("origin")}
        </span>
      </div>
      <p className="text-xs text-muted-foreground" data-testid="report-account-check-read">
        {t("readLine", {
          platform: t(`platform.${check.platform}`),
          handle: check.handle ?? "",
          date: format.dateTime(new Date(check.readAt), { dateStyle: "medium", timeZone: "UTC" }),
        })}
      </p>
      {check.figures.length > 0 && (
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold">{t("figures.title")}</h3>
          <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm" data-testid="report-account-check-figures">
            {check.figures.map((f) => (
              <div key={f.key} data-figure={f.key}>
                <dt className="text-xs text-muted-foreground">
                  <Figures text={t(`figures.${f.key}`)} />
                </dt>
                <dd className={f.value === null ? "text-muted-foreground" : "font-semibold"}>
                  {f.value === null ? t("notGiven", { platform: t(`platform.${check.platform}`) }) : <bdi dir="ltr">{format.number(f.value)}</bdi>}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      {check.summary && (
        <p className="text-sm leading-relaxed">
          <Bidi text={check.summary} />
        </p>
      )}
      <div className="flex flex-col gap-1">
        <h3 className="text-sm font-semibold">{t("findings")}</h3>
        {check.findings.length ? (
          <ul className="list-disc ps-5 text-sm" data-testid="report-account-check-findings">
            {check.findings.map((f, i) => (
              <li key={i}>
                <Bidi text={f.text} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t("noFindings")}</p>
        )}
      </div>
      {check.postsPerWeek !== null && (
        <p className="text-sm" data-testid="report-account-check-rate">
          <Figures text={t("rate", { n: String(check.postsPerWeek) })} />
        </p>
      )}
      {check.formats.length > 0 && (
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold">{t("formats")}</h3>
          <ul className="list-disc ps-5 text-sm" data-testid="report-account-check-formats">
            {check.formats.map((f) => (
              <li key={f.format}>
                {t.rich("format", {
                  format: f.format,
                  posts: String(f.posts),
                  engagement: String(f.medianEngagement),
                  f: (name) => <bdi dir="ltr">{name}</bdi>,
                  n: (figure) => <bdi dir="ltr">{figure}</bdi>,
                })}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** A plan with nothing connected, for the agency only: its social targets rest on no real figures. */
export function NoAccountConnected({ clientHref }: { clientHref: string }) {
  const t = useTranslations("reports.accountCheck");
  return (
    <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground" data-testid="report-no-account">
      {t("noneConnected")}{" "}
      <Link href={clientHref} className="underline underline-offset-4">
        {t("connectLink")}
      </Link>
    </p>
  );
}

/** Work made from links to the client's social pages alone, for the agency only. No `clientHref`: connecting would not help. */
export function LinksOnlyNote({ clientHref }: { clientHref: string | null }) {
  const t = useTranslations("reports.accountCheck");
  return (
    <p className="rounded-xl bg-warning/12 p-3 text-sm text-warning ring-1 ring-warning/35 ring-inset" data-testid="report-links-only">
      {t("linksOnly")}
      {clientHref && (
        <>
          {" "}
          <Link href={clientHref} className="underline underline-offset-4">
            {t("connectLink")}
          </Link>
        </>
      )}
    </p>
  );
}
