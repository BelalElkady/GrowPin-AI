import { SearchIcon, UserRoundPlusIcon } from "lucide-react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { ClientTable } from "@/components/clients/client-table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Link } from "@/i18n/navigation";
import { canWrite, isManager } from "@/lib/agency/permissions";
import { getMembership } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { listClients } from "@/lib/clients/queries";
import { cn } from "@/lib/utils";

const VIEWS = ["all", "ready", "gaps"] as const;
type View = (typeof VIEWS)[number];
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function ClientsPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; agencyId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { locale: rawLocale, agencyId } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  await requireUser(locale, `/app/${agencyId}/projects`);
  const membership = await getMembership(agencyId);
  if (!membership) return null;
  const sp = await searchParams;
  // The search and the chosen chip live in the URL, so a filtered list can be shared and works
  // without script. Anything unexpected is ignored.
  const q = (first(sp.q) ?? "").trim().slice(0, 100);
  const view: View = VIEWS.find((v) => v === first(sp.view)) ?? "all";
  const [t, clients] = await Promise.all([
    getTranslations("clients"),
    listClients(agencyId),
  ]);
  const writer = canWrite(membership.role);
  const base = `/app/${agencyId}/projects`;

  const ready = clients.filter((c) => c.gapCount === 0);
  const counts: Record<View, number> = { all: clients.length, ready: ready.length, gaps: clients.length - ready.length };
  const needle = q.toLocaleLowerCase(locale);
  const shown = clients
    .filter((c) => (view === "ready" ? c.gapCount === 0 : view === "gaps" ? c.gapCount > 0 : true))
    .filter((c) => !needle || c.name.toLocaleLowerCase(locale).includes(needle));
  const href = (v: View) => {
    const p = new URLSearchParams();
    if (v !== "all") p.set("view", v);
    if (q) p.set("q", q);
    const s = p.toString();
    return s ? `${base}?${s}` : base;
  };
  const label: Record<View, string> = { all: t("summary.total"), ready: t("summary.ready"), gaps: t("summary.gaps") };
  const dot: Record<View, string | null> = { all: null, ready: "bg-success", gaps: "bg-warning" };

  const teb = await getTranslations("eyebrow");
  return (
    <div className="flex flex-col gap-6 px-6 py-8">
      <PageHeader
          eyebrow={teb("clients")}
        title={t("title")}
        description={t("subtitle")}
        actions={
          writer && (
            <Button asChild data-testid="new-client">
              <Link href={`${base}/new`}>{t("new")}</Link>
            </Button>
          )
        }
      />
      {clients.length === 0 ? (
        <div
          data-testid="clients-empty"
          className="flex flex-col items-center gap-3 rounded-xl border border-dashed bg-card/40 p-10 text-center"
        >
          <span className="grid size-12 place-items-center rounded-full bg-primary/15 text-chart-1">
            <UserRoundPlusIcon className="size-6" aria-hidden />
          </span>
          <p className="font-semibold">{t("emptyTitle")}</p>
          <p className="max-w-[48ch] text-sm text-muted-foreground">
            {writer ? t("emptyBody") : t("emptyRestricted")}
          </p>
          {writer && (
            <Button asChild className="mt-1">
              <Link href={`${base}/new`}>{t("new")}</Link>
            </Button>
          )}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <nav aria-label={t("summary.label")} data-testid="clients-summary">
              <ul className="flex flex-wrap gap-2">
                {VIEWS.map((v) => {
                  const active = view === v;
                  return (
                    <li key={v}>
                      <Link
                        href={href(v)}
                        aria-current={active ? "true" : undefined}
                        data-testid={`clients-chip-${v}`}
                        className={cn(
                          "inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-colors duration-200",
                          active
                            ? "border-primary bg-primary text-primary-foreground"
                            : "bg-card shadow-card hover:border-foreground/25",
                        )}
                      >
                        {!active && dot[v] && <span aria-hidden className={cn("size-2 rounded-full", dot[v])} />}
                        {label[v]}
                        <span className="num opacity-70" data-testid={`clients-count-${v}`}>
                          {counts[v]}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </nav>
            <form method="get" role="search" className="flex w-full items-center gap-2 sm:w-auto" data-testid="clients-search">
              {view !== "all" && <input type="hidden" name="view" value={view} />}
              <div className="relative flex-1 sm:w-72">
                <SearchIcon
                  aria-hidden
                  className="pointer-events-none absolute top-1/2 start-3.5 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  type="search"
                  name="q"
                  defaultValue={q}
                  aria-label={t("search.label")}
                  placeholder={t("search.placeholder")}
                  className="ps-10"
                  data-testid="clients-search-input"
                />
              </div>
              <Button type="submit" variant="outline">
                {t("search.submit")}
              </Button>
            </form>
          </div>
          {shown.length === 0 ? (
            <div
              data-testid="clients-no-match"
              className="flex flex-col items-center gap-2 rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground"
            >
              <p>{q ? t("search.none", { q }) : t("search.noneView")}</p>
              <Link href={base} className="font-medium text-foreground underline underline-offset-4">
                {t("search.clear")}
              </Link>
            </div>
          ) : (
            <ClientTable
              agencyId={agencyId}
              clients={shown}
              // Support access is read-only (rule 7).
              canEdit={writer && !membership.support}
              canDelete={isManager(membership.role) && !membership.support}
            />
          )}
        </>
      )}
    </div>
  );
}
