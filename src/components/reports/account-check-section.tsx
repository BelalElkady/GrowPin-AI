import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import type { AccountCheck } from "@/lib/reports/account-check";
import { Bidi, Figures } from "./bidi";
import type { Audience } from "./origin-tag";

// A skip is explained to the agency only; these two can be fixed on the client page.
const FIXABLE = new Set(["no_account", "expired"]);

/**
 * What the account check read from the client's Instagram account or Facebook Page, above the posts it
 * shaped. It has no "use client" on purpose: like the rest of the report body it renders in the report's
 * language and direction. `clientHref` is the client page, already locale-prefixed, for the skip's link.
 */
export function AccountCheckSection({ check, audience, clientHref }: { check: AccountCheck; audience: Audience; clientHref?: string; named?: boolean }) {
  const t = useTranslations("reports.accountCheck");
  const format = useFormatter();

  if (check.status === "skipped") {
    // The client never sees that a check was skipped.
    if (audience === "client" || !check.reason) return null;
    return (
      <section className="flex flex-col gap-1 rounded-lg border border-dashed p-3 text-sm text-muted-foreground" data-testid="report-account-check" data-status="skipped">
        <p data-testid="report-account-check-skipped" data-reason={check.reason}>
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
    <section className="flex flex-col gap-3 rounded-lg border bg-card p-4" data-testid="report-account-check" data-status="checked">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">{t("title")}</h2>
        <span
          className="inline-block rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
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

export function NoAccountConnected(props: { clientHref: string }) {
  void props;
  return null;
}
