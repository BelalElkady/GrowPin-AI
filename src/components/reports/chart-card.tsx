import { useFormatter, useLocale, useTranslations } from "next-intl";
import {
  barPercents,
  donutArcs,
  linePoints,
  lineRuns,
  sharePercents,
} from "@/lib/reports/geometry";
import type { ReportChart } from "@/lib/reports/model";
import { OriginTag, type Audience } from "./origin-tag";

type Series = ReportChart["series"][number];

const color = (i: number) => `var(--chart-${(i % 5) + 1})`;

function useNumber() {
  const format = useFormatter();
  return (v: number | null) =>
    v == null ? "—" : format.number(v, { maximumFractionDigits: 2 });
}

function Legend({ series, audience }: { series: Series[]; audience: Audience }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {series.map((s, i) => (
        <li key={i} className="flex items-center gap-1.5">
          {series.length > 1 && (
            <span className="inline-block size-2 rounded-full" style={{ background: color(i) }} />
          )}
          {series.length > 1 && <bdi>{s.name}</bdi>}
          <OriginTag origin={s.origin} audience={audience} />
        </li>
      ))}
    </ul>
  );
}

function Bars({ series, stacked }: { series: Series[]; stacked: boolean }) {
  const n = useNumber();
  const labels = series[0]?.points.map((p) => p.label) ?? [];
  const totals = labels.map((_, i) =>
    series.reduce((s, x) => s + (x.points[i]?.value ?? 0), 0),
  );
  const stackScale = barPercents(totals);
  return (
    <div className="flex flex-col gap-2">
      {labels.map((label, i) => (
        <div
          key={i}
          className="grid grid-cols-[6rem_1fr] items-center gap-2 text-xs"
        >
          <bdi className="truncate">{label}</bdi>
          {stacked ? (
            <div
              className="flex h-4 overflow-hidden rounded bg-muted"
              style={{ width: `${stackScale[i]}%` }}
            >
              {series.map((s, si) => {
                const v = s.points[i]?.value ?? 0;
                return (
                  <div
                    key={si}
                    title={`${s.name}: ${n(v)}`}
                    style={{
                      background: color(si),
                      flexGrow: Math.max(0, v),
                      flexBasis: 0,
                    }}
                  />
                );
              })}
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              {series.map((s, si) => {
                const v = s.points[i]?.value ?? null;
                const pct = barPercents(s.points.map((p) => p.value))[i] ?? 0;
                return (
                  <div key={si} className="flex items-center gap-2">
                    <div
                      className="h-3 rounded bg-muted"
                      style={{ width: "100%" }}
                    >
                      <div
                        className="h-3 rounded"
                        style={{ width: `${pct}%`, background: color(si) }}
                      />
                    </div>
                    <span
                      dir="ltr"
                      className="w-14 shrink-0 text-end tabular-nums"
                    >
                      {n(v)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

function Funnel({ series }: { series: Series[] }) {
  const n = useNumber();
  const pts = series[0]?.points ?? [];
  const pct = barPercents(pts.map((p) => p.value));
  return (
    <div className="flex flex-col items-center gap-1">
      {pts.map((p, i) => (
        <div
          key={i}
          className="flex h-7 items-center justify-center rounded px-2 text-xs font-medium text-primary-foreground"
          style={{
            width: `${Math.max(pct[i], 18)}%`,
            background: color(0),
            opacity: 1 - i * 0.15,
          }}
        >
          <bdi className="truncate">
            {p.label} <span dir="ltr">{n(p.value)}</span>
          </bdi>
        </div>
      ))}
    </div>
  );
}

function Donut({ series }: { series: Series[] }) {
  const n = useNumber();
  const s = series[0];
  if (!s) return null;
  const r = 40;
  const c = 2 * Math.PI * r;
  const arcs = donutArcs(
    s.points.map((p) => p.value),
    c,
  );
  const shares = sharePercents(s.points.map((p) => p.value));
  return (
    <div className="flex flex-wrap items-center gap-4">
      <svg
        viewBox="0 0 100 100"
        className="size-28 shrink-0 -rotate-90"
        role="img"
        aria-label={s.name}
      >
        <circle
          cx="50"
          cy="50"
          r={r}
          fill="none"
          stroke="var(--muted)"
          strokeWidth="14"
        />
        {arcs.map((a, i) => (
          <circle
            key={i}
            cx="50"
            cy="50"
            r={r}
            fill="none"
            stroke={color(i)}
            strokeWidth="14"
            strokeDasharray={`${a.dash} ${a.gap}`}
            strokeDashoffset={a.offset}
          />
        ))}
      </svg>
      <ul className="flex flex-col gap-1 text-xs">
        {s.points.map((p, i) => (
          <li key={i} className="flex items-center gap-1.5">
            <span
              className="inline-block size-2 rounded-full"
              style={{ background: color(i) }}
            />
            <bdi>{p.label}</bdi>
            <span dir="ltr" className="tabular-nums">
              {n(p.value)} ({shares[i]}%)
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Line({ series }: { series: Series[] }) {
  const rtl = useLocale() === "ar";
  const n = useNumber();
  const w = 300;
  const h = 100;
  const max = Math.max(
    0,
    ...series.flatMap((s) => s.points.map((p) => p.value ?? 0)),
  );
  const labels = series[0]?.points.map((p) => p.label) ?? [];
  return (
    <div className="flex flex-col gap-1">
      <svg viewBox={`-6 -6 ${w + 12} ${h + 12}`} className="w-full" role="img">
        <line x1="0" y1={h} x2={w} y2={h} stroke="var(--border)" />
        {series.map((s, si) => {
          const pts = linePoints(
            s.points.map((p) => p.value),
            w,
            h,
            max,
            rtl,
          );
          return (
            <g key={si}>
              {lineRuns(pts).map((run, ri) => (
                <polyline
                  key={ri}
                  points={run}
                  fill="none"
                  stroke={color(si)}
                  strokeWidth="2.5"
                />
              ))}
              {pts.map((p, pi) =>
                p.y == null ? null : (
                  <circle key={pi} cx={p.x} cy={p.y} r="3" fill={color(si)} />
                ),
              )}
            </g>
          );
        })}
      </svg>
      <div className="flex justify-between text-[10px] text-muted-foreground">
        {labels.map((l, i) => (
          <bdi key={i}>{l}</bdi>
        ))}
      </div>
      <p className="text-[10px] text-muted-foreground" dir="ltr">
        max {n(max)}
      </p>
    </div>
  );
}

function DataTable({ series }: { series: Series[] }) {
  const n = useNumber();
  const labels = series[0]?.points.map((p) => p.label) ?? [];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-start text-muted-foreground">
            <th className="p-1 text-start" />
            {series.map((s, i) => (
              <th key={i} className="p-1 text-start font-medium">
                <bdi>{s.name}</bdi>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {labels.map((l, i) => (
            <tr key={i} className="border-t">
              <td className="p-1">
                <bdi>{l}</bdi>
              </td>
              {series.map((s, si) => (
                <td key={si} className="p-1 tabular-nums" dir="ltr">
                  {n(s.points[i]?.value ?? null)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ChartCard({ chart, audience = "agency", scope = "report" }: { chart: ReportChart; audience?: Audience; scope?: string }) {
  const t = useTranslations("reports");
  const empty = chart.series.every((s) =>
    s.points.every((p) => p.value == null),
  );
  return (
    <figure
      className="flex flex-col gap-3 rounded-lg border bg-card p-4"
      data-testid={`${scope}-chart`}
      data-chart-type={chart.type}
    >
      <figcaption className="text-sm font-semibold">
        <bdi>{chart.title}</bdi>
      </figcaption>
      {empty ? (
        <p className="text-sm text-muted-foreground">{t("chartNoData")}</p>
      ) : chart.type === "bar" || chart.type === "stacked_bar" ? (
        <Bars series={chart.series} stacked={chart.type === "stacked_bar"} />
      ) : chart.type === "funnel" ? (
        <Funnel series={chart.series} />
      ) : chart.type === "donut" ? (
        <Donut series={chart.series} />
      ) : chart.type === "line" ? (
        <Line series={chart.series} />
      ) : (
        <DataTable series={chart.series} />
      )}
      <Legend series={chart.series} audience={audience} />
    </figure>
  );
}
