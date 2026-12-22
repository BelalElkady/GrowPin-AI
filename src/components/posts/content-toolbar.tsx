import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { POST_STATUSES } from "@/lib/posts/content";
import { filtersHref, type PostFilters, shiftMonth } from "@/lib/posts/filters";
import { CHANNELS } from "@/lib/reports/channels";
import { cn } from "@/lib/utils";

const selectClass =
  "h-9 min-w-0 rounded-xl border border-input bg-transparent px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

// The filters live in the address, so a filtered calendar can be shared. `clients` is null where the
// client is already chosen; `children` are the page's own actions, at the far end.
export function ContentToolbar({
  base,
  keep,
  filters,
  clients,
  children,
}: {
  base: string;
  keep: Record<string, string>;
  filters: PostFilters;
  clients: { id: string; name: string }[] | null;
  children?: ReactNode;
}) {
  const t = useTranslations("content");
  const tch = useTranslations("runs.calendar.channel");
  const format = useFormatter();
  const href = (change: Partial<PostFilters>) => filtersHref(base, { ...filters, ...change }, keep);
  const active = filters.clientId || filters.channel || filters.status;
  const select = (name: string, label: string, value: string | null, options: [string, string][]) => (
    <label className="flex min-w-32 flex-1 flex-col gap-1 text-xs text-muted-foreground sm:flex-none">
      {label}
      <select name={name} defaultValue={value ?? ""} className={selectClass} data-testid={`filter-${name}`}>
        <option value="">{t("all")}</option>
        {options.map(([key, text]) => (
          <option key={key} value={key}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="flex flex-col gap-4">
      {/* A plain GET form. Keyed by the filters, so clearing them also resets the boxes. */}
      <form key={href({})} method="get" className="flex flex-wrap items-end gap-3" data-testid="content-filters">
        {Object.entries(keep).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        {filters.view === "list" && <input type="hidden" name="view" value="list" />}
        <input type="hidden" name="month" value={filters.month} />
        {clients &&
          select(
            "client",
            t("client"),
            filters.clientId,
            clients.map((c) => [c.id, c.name]),
          )}
        {select("channel", t("channel"), filters.channel, CHANNELS.map((c) => [c, tch(c)]))}
        {select("status", t("statusLabel"), filters.status, POST_STATUSES.map((s) => [s, t(`status.${s}`)]))}
        <Button type="submit" variant="outline" data-testid="filter-apply">
          {t("apply")}
        </Button>
        {active && (
          <Link href={href({ clientId: null, channel: null, status: null })} className="text-sm text-muted-foreground underline underline-offset-4">
            {t("clear")}
          </Link>
        )}
      </form>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <Button asChild variant="outline" size="icon-sm">
            <Link href={href({ month: shiftMonth(filters.month, -1) })} aria-label={t("previousMonth")} data-testid="month-previous">
              <ChevronLeftIcon className="rtl:rotate-180" aria-hidden />
            </Link>
          </Button>
          <h2 className="min-w-36 text-center text-base font-semibold" data-testid="month-title">
            {format.dateTime(new Date(`${filters.month}-01T00:00:00Z`), { month: "long", year: "numeric", timeZone: "UTC" })}
          </h2>
          <Button asChild variant="outline" size="icon-sm">
            <Link href={href({ month: shiftMonth(filters.month, 1) })} aria-label={t("nextMonth")} data-testid="month-next">
              <ChevronRightIcon className="rtl:rotate-180" aria-hidden />
            </Link>
          </Button>
        </div>
        <div className="flex gap-1 rounded-full border p-1">
          {(["month", "list"] as const).map((view) => (
            <Link
              key={view}
              href={href({ view })}
              aria-current={filters.view === view ? "true" : undefined}
              data-testid={`view-${view}`}
              className={cn(
                "rounded-full px-3 py-1 text-sm font-medium",
                filters.view === view ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t(`view.${view}`)}
            </Link>
          ))}
        </div>
        <div className="ms-auto flex flex-wrap items-center gap-2">{children}</div>
      </div>
    </div>
  );
}
