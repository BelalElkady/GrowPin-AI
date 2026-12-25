import { useFormatter, useLocale, useTranslations } from "next-intl";
import {
  axisTicks,
  dedupeCharts,
  donutLabels,
  niceMax,
  normalizeChart,
  stepRates,
} from "@/lib/reports/chart-shape";
import {
  donutArcs,
  linePoints,
  lineRuns,
  sharePercents,
} from "@/lib/reports/geometry";
import type { ReportChart } from "@/lib/reports/model";
import { Bidi, Figures } from "./bidi";
import { OriginTag, type Audience } from "./origin-tag";

type Series = ReportChart["series"][number];

const color = (i: number) => `var(--chart-${(i % 6) + 1})`;
const PLOT = "h-44";

function useNumbers() {
  const format = useFormatter();
  return {
    n: (v: number | null) =>
      v == null ? "—" : format.number(v, { maximumFractionDigits: 2 }),
    short: (v: number | null) =>
      v == null
        ? "—"
        : format.number(v, { notation: "compact", maximumFractionDigits: 1 }),
  };
}

const pctOf = (v: number | null, top: number) =>
  v == null || top <= 0 ? 0 : Math.min(100, (Math.max(0, v) / top) * 100);

function Legend({ series, audience }: { series: Series[]; audience: Audience }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {series.map((s, i) => (
        <li key={i} className="flex items-center gap-1.5">
          {series.length > 1 && (
            <span className="inline-block size-2.5 rounded-sm" style={{ background: color(i) }} />
          )}
          {series.length > 1 && <Bidi text={s.name} />}
          <OriginTag origin={s.origin} audience={audience} />
        </li>
      ))}
    </ul>
  );
}

// Vertical grouped columns with a value axis and gridlines: the way to compare a few categories.
function Columns({ series }: { series: Series[] }) {
  const { short } = useNumbers();
  const labels = series[0]?.points.map((p) => p.label) ?? [];
  const max = Math.max(0, ...series.flatMap((s) => s.points.map((p) => p.value ?? 0)));
  const top = niceMax(max);
  const ticks = axisTicks(top, 4);
  const showValues = labels.length * series.length <= 12;
  return (
    <div className="grid grid-cols-[2.75rem_1fr] gap-x-2 gap-y-1.5" data-testid="chart-columns">
      <div className={`relative mt-5 ${PLOT}`}>
        {ticks.map((t) => (
          <span
            key={t}
            dir="ltr"
            className="absolute end-0 translate-y-1/2 text-[11px] tabular-nums text-muted-foreground"
            style={{ bottom: `${pctOf(t, top)}%` }}
          >
            {short(t)}
          </span>
        ))}
      </div>
      <div className={`relative mt-5 ${PLOT} border-b`}>
        {ticks.slice(1).map((t) => (
          <div
            key={t}
            className="absolute inset-x-0 border-t border-dashed border-border"
            style={{ bottom: `${pctOf(t, top)}%` }}
          />
        ))}
        <div className="relative flex h-full items-end justify-around">
          {labels.map((label, i) => (
            <div key={i} className="flex h-full min-w-0 flex-1 items-end justify-center gap-1 px-1">
              {series.map((s, si) => {
                const v = s.points[i]?.value ?? null;
                return (
                  <div
                    key={si}
                    className="relative w-full max-w-11 rounded-t-md"
                    style={{ height: `${pctOf(v, top)}%`, background: color(si), minHeight: v ? 2 : 0 }}
                    title={`${s.name} · ${label}: ${v ?? "—"}`}
                  >
                    {showValues && (
                      <span
                        dir="ltr"
                        className="absolute inset-x-0 -top-4 text-center text-[11px] font-medium tabular-nums"
                      >
                        {short(v)}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <span />
      <div className="flex justify-around text-[11px] leading-tight">
        {labels.map((label, i) => (
          <Bidi key={i} className="min-w-0 flex-1 break-words px-0.5 text-center" text={label} />
        ))}
      </div>
    </div>
  );
}

// Horizontal grouped bars: for many categories or long names, where the names need room to wrap.
function RowBars({ series }: { series: Series[] }) {
  const { n } = useNumbers();
  const labels = series[0]?.points.map((p) => p.label) ?? [];
  const max = Math.max(0, ...series.flatMap((s) => s.points.map((p) => p.value ?? 0)));
  return (
    <div className="flex flex-col gap-3" data-testid="chart-rows">
      {labels.map((label, i) => (
        <div key={i} className="grid grid-cols-[minmax(5rem,9rem)_1fr] items-center gap-3 text-xs">
          <Bidi className="break-words leading-tight" text={label} />
          <div className="flex flex-col gap-1">
            {series.map((s, si) => {
              const v = s.points[i]?.value ?? null;
              return (
                <div key={si} className="flex items-center gap-2" title={`${s.name}: ${n(v)}`}>
                  <div className="h-3.5 flex-1 rounded-sm bg-muted">
                    <div
                      className="h-full rounded-sm"
                      style={{ width: `${pctOf(v, max)}%`, background: color(si), minWidth: v ? 3 : 0 }}
                    />
                  </div>
                  <span dir="ltr" className="w-16 shrink-0 text-end font-medium tabular-nums">
                    {n(v)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function Bars({ series }: { series: Series[] }) {
  const labels = series[0]?.points.map((p) => p.label) ?? [];
  const longest = Math.max(0, ...labels.map((l) => l.length));
  return labels.length <= 7 && longest <= 18 ? <Columns series={series} /> : <RowBars series={series} />;
}

// Horizontal stacked bars: each row is one category, split by series, on a shared scale.
function Stacked({ series, rtl }: { series: Series[]; rtl: boolean }) {
  const { n, short } = useNumbers();
  const t = useTranslations("reports");
  const labels = series[0]?.points.map((p) => p.label) ?? [];
  const totals = labels.map((_, i) => series.reduce((s, x) => s + Math.max(0, x.points[i]?.value ?? 0), 0));
  const top = niceMax(Math.max(0, ...totals));
  const ticks = axisTicks(top, 4);
  return (
    <div className="flex flex-col gap-2.5" data-testid="chart-stacked">
      {labels.map((label, i) => (
        <div key={i} className="grid grid-cols-[minmax(4rem,8rem)_1fr] items-center gap-3 text-xs">
          <Bidi className="break-words leading-tight" text={label} />
          <div className="flex items-center gap-2">
            <div className="h-5 flex-1">
              <div className="flex h-full gap-0.5 overflow-hidden rounded-sm" style={{ width: `${pctOf(totals[i], top)}%` }}>
                {series.map((s, si) => {
                  const v = s.points[i]?.value ?? 0;
                  return (
                    <div
                      key={si}
                      title={`${s.name}: ${n(v)}`}
                      style={{ background: color(si), flexGrow: Math.max(0, v), flexBasis: 0 }}
                    />
                  );
                })}
              </div>
            </div>
            <span dir="ltr" className="w-14 shrink-0 text-end font-medium tabular-nums" title={t("chartTotal", { value: n(totals[i]) })}>
              {short(totals[i])}
            </span>
          </div>
        </div>
      ))}
      <div className="grid grid-cols-[minmax(4rem,8rem)_1fr] gap-3 text-[11px] text-muted-foreground">
        <span />
        <div className="relative me-16 h-3 border-t">
          {ticks.map((tk) => (
            <span
              key={tk}
              dir="ltr"
              className={`absolute pt-0.5 tabular-nums ${rtl ? "translate-x-1/2" : "-translate-x-1/2"}`}
              style={{ insetInlineStart: `${pctOf(tk, top)}%` }}
            >
              {short(tk)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

// A funnel: stages from widest to narrowest, with the share that made it through each step.
function Funnel({ series }: { series: Series[] }) {
  const { n } = useNumbers();
  const t = useTranslations("reports");
  const format = useFormatter();
  if (series.length > 1) return <RowBars series={series} />;
  const pts = series[0]?.points ?? [];
  const max = Math.max(0, ...pts.map((p) => p.value ?? 0));
  const rates = stepRates(pts.map((p) => p.value));
  return (
    <div className="flex flex-col gap-1.5" data-testid="chart-funnel">
      {pts.map((p, i) => (
        <div key={i} className="grid grid-cols-[minmax(4.5rem,8rem)_1fr_6.5rem] items-center gap-3 text-xs">
          <Bidi className="break-words leading-tight" text={p.label} />
          <div className="flex h-8 justify-center rounded-sm bg-muted/50">
            <div
              className="h-full rounded-sm"
              style={{ width: `${Math.max(4, pctOf(p.value, max))}%`, background: color(0), opacity: 1 - i * 0.14 }}
            />
          </div>
          <div className="flex flex-col items-start leading-tight">
            <span dir="ltr" className="text-sm font-semibold tabular-nums">{n(p.value)}</span>
            {rates[i] != null && (
              <span className="text-[11px] text-muted-foreground">
                <Figures text={t("funnelRate", { pct: format.number(rates[i]!, { maximumFractionDigits: 1 }) })} />
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function Donut({ series }: { series: Series[] }) {
  const { n, short } = useNumbers();
  const s = series[0];
  if (!s) return null;
  const r = 36;
  const c = 2 * Math.PI * r;
  const values = s.points.map((p) => p.value);
  const arcs = donutArcs(values, c);
  const shares = sharePercents(values);
  const labels = donutLabels(values, r);
  const total = values.reduce<number>((a, v) => a + Math.max(0, v ?? 0), 0);
  return (
    <div className="flex flex-wrap items-center gap-5" data-testid="chart-donut">
      <svg viewBox="0 0 100 100" className="size-44 shrink-0" role="img" aria-label={s.name}>
        <g transform="rotate(-90 50 50)">
          <circle cx="50" cy="50" r={r} fill="none" stroke="var(--muted)" strokeWidth="18" />
          {arcs.map((a, i) => (
            <circle
              key={i}
              cx="50"
              cy="50"
              r={r}
              fill="none"
              stroke={color(i)}
              strokeWidth="18"
              strokeDasharray={`${Math.max(0, a.dash - (arcs.length > 1 ? 0.8 : 0))} ${a.gap + (arcs.length > 1 ? 0.8 : 0)}`}
              strokeDashoffset={a.offset}
            />
          ))}
        </g>
        {labels.map((l, i) =>
          l ? (
            <text
              key={i}
              x={l.x}
              y={l.y}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize="6"
              fontWeight="700"
              fill="#fff"
              stroke="rgba(0,0,0,0.55)"
              strokeWidth="1.1"
              paintOrder="stroke"
            >
              {Math.round(l.pct)}%
            </text>
          ) : null,
        )}
        <text x="50" y="50" textAnchor="middle" dominantBaseline="central" fontSize="9" fontWeight="700" fill="currentColor">
          {short(total)}
        </text>
      </svg>
      <ul className="flex min-w-40 flex-1 flex-col gap-1.5 text-xs">
        {s.points.map((p, i) => (
          <li key={i} className="flex items-center gap-2">
            <span className="inline-block size-2.5 shrink-0 rounded-sm" style={{ background: color(i) }} />
            <Bidi className="flex-1 break-words leading-tight" text={p.label} />
            <span dir="ltr" className="tabular-nums text-muted-foreground">
              {n(p.value)} · {shares[i]}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// A trend: gridlines, a soft fill under the first line, dots with their values when there are few.
function Line({ series, rtl }: { series: Series[]; rtl: boolean }) {
  const { short } = useNumbers();
  const max = Math.max(0, ...series.flatMap((s) => s.points.map((p) => p.value ?? 0)));
  const top = niceMax(max);
  const ticks = axisTicks(top, 4);
  const labels = series[0]?.points.map((p) => p.label) ?? [];
  const n = labels.length;
  const inset = (x: number) => 4 + x * 0.92; // keep the first and last dot inside the plot
  const every = n > 8 ? Math.ceil(n / 8) : 1;
  return (
    <div className="grid grid-cols-[2.75rem_1fr] gap-x-2 gap-y-1.5" data-testid="chart-line">
      <div className={`relative mt-5 ${PLOT}`}>
        {ticks.map((t) => (
          <span
            key={t}
            dir="ltr"
            className="absolute end-0 translate-y-1/2 text-[11px] tabular-nums text-muted-foreground"
            style={{ bottom: `${pctOf(t, top)}%` }}
          >
            {short(t)}
          </span>
        ))}
      </div>
      <div className={`relative mt-5 ${PLOT} border-b`}>
        {ticks.slice(1).map((t) => (
          <div
            key={t}
            className="absolute inset-x-0 border-t border-dashed border-border"
            style={{ bottom: `${pctOf(t, top)}%` }}
          />
        ))}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full" role="img">
          {series.map((s, si) => {
            const pts = linePoints(
              s.points.map((p) => p.value),
              100,
              100,
              top,
              rtl,
            ).map((p) => ({ x: inset(p.x), y: p.y }));
            return (
              <g key={si}>
                {si === 0 &&
                  lineRuns(pts).map((run, ri) => {
                    const xs = run.split(" ").map((q) => q.split(",")[0]);
                    return (
                      <polygon
                        key={`a${ri}`}
                        points={`${xs[0]},100 ${run} ${xs[xs.length - 1]},100`}
                        fill={color(0)}
                        opacity="0.14"
                      />
                    );
                  })}
                {lineRuns(pts).map((run, ri) => (
                  <polyline
                    key={ri}
                    points={run}
                    fill="none"
                    stroke={color(si)}
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
              </g>
            );
          })}
        </svg>
        {series.map((s, si) =>
          linePoints(
            s.points.map((p) => p.value),
            100,
            100,
            top,
            rtl,
          ).map((p, pi) =>
            p.y == null ? null : (
              <span
                key={`${si}-${pi}`}
                className="absolute size-2.5 -translate-x-1/2 translate-y-1/2 rounded-full ring-2 ring-card"
                style={{ left: `${inset(p.x)}%`, bottom: `${100 - p.y}%`, background: color(si) }}
                title={`${s.name} · ${s.points[pi]?.label}: ${s.points[pi]?.value ?? "—"}`}
              >
                {si === 0 && n <= 8 && (
                  <span dir="ltr" className="absolute -top-4 start-1/2 -translate-x-1/2 text-[11px] font-medium tabular-nums">
                    {short(s.points[pi]?.value ?? null)}
                  </span>
                )}
              </span>
            ),
          ),
        )}
      </div>
      <span />
      <div className="relative h-7 text-[11px]">
        {labels.map((l, i) => {
          if (i % every) return null;
          const frac = n <= 1 ? 0.5 : i / (n - 1);
          const x = inset((rtl ? 1 - frac : frac) * 100);
          return (
            <span key={i} className="absolute max-w-20 -translate-x-1/2 text-center leading-tight" style={{ left: `${x}%` }}>
              <Bidi text={l} />
            </span>
          );
        })}
      </div>
    </div>
  );
}

function DataTable({ series }: { series: Series[] }) {
  const { n } = useNumbers();
  const labels = series[0]?.points.map((p) => p.label) ?? [];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-start text-muted-foreground">
            <th className="p-1.5 text-start" />
            {series.map((s, i) => (
              <th key={i} className="p-1.5 text-start font-medium">
                <Bidi text={s.name} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {labels.map((l, i) => (
            <tr key={i} className="border-t">
              <td className="p-1.5">
                <Bidi text={l} />
              </td>
              {series.map((s, si) => (
                <td key={si} className="p-1.5 tabular-nums">
                  <bdi dir="ltr">{n(s.points[i]?.value ?? null)}</bdi>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ChartCard({ chart: raw, audience = "agency", scope = "report" }: { chart: ReportChart; audience?: Audience; scope?: string }) {
  const t = useTranslations("reports");
  const rtl = useLocale() === "ar";
  const chart = normalizeChart(raw);
  const empty = chart.series.every((s) => s.points.every((p) => p.value == null));
  return (
    <figure
      className="flex break-inside-avoid flex-col gap-4 rounded-lg border bg-card p-4"
      data-testid={`${scope}-chart`}
      data-chart-type={raw.type}
    >
      <figcaption className="text-sm font-semibold">
        <Bidi text={chart.title} />
      </figcaption>
      {empty ? (
        <p className="text-sm text-muted-foreground">{t("chartNoData")}</p>
      ) : chart.type === "bar" ? (
        <Bars series={chart.series} />
      ) : chart.type === "stacked_bar" ? (
        <Stacked series={chart.series} rtl={rtl} />
      ) : chart.type === "funnel" ? (
        <Funnel series={chart.series} />
      ) : chart.type === "donut" ? (
        <Donut series={chart.series} />
      ) : chart.type === "line" ? (
        <Line series={chart.series} rtl={rtl} />
      ) : (
        <DataTable series={chart.series} />
      )}
      <Legend series={chart.series} audience={audience} />
    </figure>
  );
}

// All of a report's charts: repeats are dropped, and a last odd chart takes the full width.
export function ChartGrid({ charts, audience = "agency", scope = "report", testId }: { charts: ReportChart[]; audience?: Audience; scope?: string; testId?: string }) {
  const list = dedupeCharts(charts);
  if (!list.length) return null;
  return (
    <div className="grid gap-4 lg:grid-cols-2 lg:[&>*:last-child:nth-child(odd)]:col-span-2" data-testid={testId}>
      {list.map((c, i) => (
        <ChartCard key={i} chart={c} audience={audience} scope={scope} />
      ))}
    </div>
  );
}
