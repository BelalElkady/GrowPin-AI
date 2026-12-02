import { useTranslations } from "next-intl";
import { Bidi } from "./bidi";
import { sourcesUsed, type ReportData } from "@/lib/reports/model";

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-sm font-semibold">{title}</h3>
      <ul className="list-disc ps-5 text-sm text-muted-foreground">
        {items.map((s, i) => (
          <li key={i}>
            <Bidi text={s} />
          </li>
        ))}
      </ul>
    </div>
  );
}

// The client's simplified "Data used and limitations" (spec 7.7): what the figures rest on and
// what is missing, without internal references.
export function ClientLimitations({ data }: { data: ReportData }) {
  const t = useTranslations("reports.evidence");
  const tc = useTranslations("reports.clientEvidence");
  const ts = useTranslations("reports.sourceKinds");
  const kinds = [...new Set(sourcesUsed(data).map((s) => s.kind))];
  if (!kinds.length && !data.data_gaps.length && !data.assumptions.length && !data.risks.length) return null;
  return (
    <section className="flex flex-col gap-3 rounded-lg border bg-card p-4" data-testid="shared-limitations">
      <h2 className="text-sm font-semibold">{tc("title")}</h2>
      {kinds.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {tc("basedOn")} {kinds.map((k) => (ts.has(k) ? ts(k) : k)).join(", ")}
        </p>
      )}
      <List title={t("gaps")} items={data.data_gaps} />
      <List title={t("assumptions")} items={data.assumptions} />
      <List title={t("risks")} items={data.risks} />
    </section>
  );
}
