import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { FILTER_STATUSES, type RunFilters } from "@/lib/runs/filters";

const selectClass =
  "h-10 min-w-40 rounded-xl border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

// A plain GET form: the filters live in the URL, so a filtered page can be shared and works without script.
export function RunsFilters({
  agencyId,
  filters,
  clients,
  types,
}: {
  agencyId: string;
  filters: RunFilters;
  clients: { id: string; name: string }[];
  types: { key: string; name: string }[];
}) {
  const t = useTranslations("runs.list");
  const ts = useTranslations("runs.status");
  const active = filters.status || filters.clientId || filters.typeKey;
  return (
    <form method="get" className="flex flex-wrap items-end gap-3" data-testid="runs-filters">
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        {t("status")}
        <select name="status" defaultValue={filters.status ?? ""} className={selectClass} data-testid="filter-status">
          <option value="">{t("all")}</option>
          {FILTER_STATUSES.map((s) => (
            <option key={s} value={s}>
              {ts(s)}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        {t("client")}
        <select name="client" defaultValue={filters.clientId ?? ""} className={selectClass} data-testid="filter-client">
          <option value="">{t("all")}</option>
          {clients.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        {t("type")}
        <select name="type" defaultValue={filters.typeKey ?? ""} className={selectClass} data-testid="filter-type">
          <option value="">{t("all")}</option>
          {types.map((d) => (
            <option key={d.key} value={d.key}>
              {d.name}
            </option>
          ))}
        </select>
      </label>
      <Button type="submit" variant="outline" data-testid="filter-apply">
        {t("apply")}
      </Button>
      {active && (
        <Link href={`/app/${agencyId}/runs`} className="text-sm text-muted-foreground underline underline-offset-4" data-testid="filter-clear">
          {t("clear")}
        </Link>
      )}
    </form>
  );
}
