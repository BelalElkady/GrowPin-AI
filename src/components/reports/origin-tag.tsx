import { useTranslations } from "next-intl";
import type { Origin } from "@/lib/reports/model";

const STYLE: Record<Origin, string> = {
  client_data: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  target: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  assumption: "bg-orange-500/15 text-orange-700 dark:text-orange-300",
  benchmark: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  unknown: "bg-muted text-muted-foreground",
  edited: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
};

// Every figure says where it came from (BRD BR-05, BR-09).
export function OriginTag({
  origin,
  testId,
}: {
  origin: Origin;
  testId?: string;
}) {
  const t = useTranslations("reports.origin");
  return (
    <span
      className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${STYLE[origin]}`}
      data-testid={testId}
      data-origin={origin}
    >
      {t(origin)}
    </span>
  );
}
