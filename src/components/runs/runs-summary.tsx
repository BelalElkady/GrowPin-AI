import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { runsQueryString, type RunFilters } from "@/lib/runs/filters";
import { STATUS_CHIPS, type RunCounts } from "@/lib/runs/queries";
import { cn } from "@/lib/utils";

const DOT: Record<(typeof STATUS_CHIPS)[number], string> = {
  running: "bg-primary",
  waiting_for_input: "bg-warning",
  completed: "bg-success",
  failed: "bg-destructive",
};

// The Runs list at a glance: how many runs are in each headline state. Each chip is also the
// quickest filter, keeping the client and deliverable already chosen.
export function RunsSummary({
  agencyId,
  counts,
  filters,
}: {
  agencyId: string;
  counts: RunCounts;
  filters: RunFilters;
}) {
  const t = useTranslations("runs.list");
  const ts = useTranslations("runs.status");
  const href = (status: RunFilters["status"]) => {
    const q = runsQueryString({ ...filters, status, page: 1 });
    return `/app/${agencyId}/runs${q ? `?${q}` : ""}`;
  };
  const chip = (active: boolean) =>
    cn(
      "inline-flex h-9 items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-colors duration-200",
      active
        ? "border-primary bg-primary text-primary-foreground"
        : "bg-card text-foreground shadow-card hover:border-foreground/25",
    );
  return (
    <nav aria-label={t("summary")} data-testid="runs-summary">
      <ul className="flex flex-wrap gap-2">
        <li>
          <Link href={href(null)} className={chip(!filters.status)} aria-current={!filters.status ? "true" : undefined} data-testid="runs-chip-all">
            {t("all")}
            <span className="tabular-nums opacity-70">{counts.all}</span>
          </Link>
        </li>
        {STATUS_CHIPS.map((s) => {
          const active = filters.status === s;
          return (
            <li key={s}>
              <Link href={href(s)} className={chip(active)} aria-current={active ? "true" : undefined} data-testid={`runs-chip-${s}`}>
                {!active && <span aria-hidden className={cn("size-2 rounded-full", DOT[s])} />}
                {ts(s)}
                <span className="tabular-nums opacity-70" data-testid={`runs-count-${s}`}>
                  {counts[s]}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
