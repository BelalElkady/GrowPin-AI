import { CheckCircle2Icon, CircleIcon } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import { getAgencyCounts, getMembership } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";

export default async function AgencyHomePage({
  params,
}: {
  params: Promise<{ locale: string; agencyId: string }>;
}) {
  const { locale: rawLocale, agencyId } = await params;
  setRequestLocale(resolveLocale(rawLocale));
  // The layout renders the no-access panel for non-members, but pages are
  // not guaranteed to be gated by it, so check here too.
  const membership = await getMembership(agencyId);
  if (!membership) return null;
  const [t, counts] = await Promise.all([
    getTranslations("agencyHome"),
    getAgencyCounts(agencyId),
  ]);
  const base = `/app/${agencyId}`;
  const steps = [
    { key: "created", done: true, href: null },
    { key: "invite", done: counts.members > 1, href: `${base}/team` },
    { key: "client", done: counts.clients > 0, href: `${base}/clients/new` },
  ] as const;

  return (
    <div className="flex flex-col gap-6 p-6">
      <h1 className="text-2xl font-bold" data-testid="agency-name">
        {membership.agency.name}
      </h1>
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t("clients")}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold" data-testid="count-clients">
              {counts.clients}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t("members")}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-3xl font-bold" data-testid="count-members">
              {counts.members}
            </p>
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{t("gettingStarted")}</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="flex flex-col gap-3" data-testid="checklist">
            {steps.map((s) => (
              <li
                key={s.key}
                data-done={s.done}
                className="flex items-center gap-2 text-sm"
              >
                {s.done ? (
                  <CheckCircle2Icon className="size-5 text-primary" aria-hidden />
                ) : (
                  <CircleIcon
                    className="size-5 text-muted-foreground"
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
        </CardContent>
      </Card>
    </div>
  );
}
