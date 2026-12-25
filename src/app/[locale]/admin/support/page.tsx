import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { listOpenSupportGrants } from "@/lib/support/queries";

export default async function AdminSupport({ params }: { params: Promise<{ locale: string }> }) {
  const locale = resolveLocale((await params).locale);
  setRequestLocale(locale);
  const [t, grants] = await Promise.all([getTranslations("admin.support"), listOpenSupportGrants()]);
  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-3xl leading-tight font-bold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("intro")}</p>
      </div>
      {grants.length === 0 ? (
        <p className="text-sm text-muted-foreground" data-testid="support-none">{t("none")}</p>
      ) : (
        <ul className="flex flex-col gap-2" data-testid="support-open">
          {grants.map((g) => (
            <li key={g.grantId} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-sm" data-testid="support-open-row">
              <span>
                <bdi className="font-medium">{g.clientName}</bdi> · <bdi>{g.agencyName}</bdi>
              </span>
              <span className="text-muted-foreground">{t("until", { date: fmt.format(new Date(g.expiresAt)) })}</span>
              <Link href={`/app/${g.agencyId}/projects/${g.clientId}`} className="underline underline-offset-4" data-testid="support-open-link">
                {t("open")}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
