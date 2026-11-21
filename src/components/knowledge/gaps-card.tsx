import { useTranslations } from "next-intl";
import type { Gap } from "@/lib/knowledge/gaps";

export function GapsCard({ gaps }: { gaps: Gap[] }) {
  const t = useTranslations("knowledge");
  return (
    <div
      data-testid="gaps-card"
      className="flex flex-col gap-3 rounded-xl border p-4"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">{t("gaps.title")}</h3>
        <span
          data-testid="gaps-count"
          className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium"
        >
          {gaps.length}
        </span>
      </div>
      {gaps.length === 0 ? (
        <p data-testid="gaps-empty" className="text-sm text-muted-foreground">
          {t("gaps.none")}
        </p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {gaps.map((g) => (
            <li key={g.key} data-testid={`gap-${g.key}`}>
              <span className="font-medium">{t(`fields.${g.key}.label`)}</span>
              <span className="text-muted-foreground">
                {" "}
                - {t(`gaps.reason.${g.reason}`)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
