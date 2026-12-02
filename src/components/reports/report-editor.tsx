"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import { textDirection } from "@/lib/i18n/direction";
import { saveReportEditsAction } from "@/lib/reports/actions";
import type { ReportEdits } from "@/lib/reports/edit";

const textareaClass =
  "min-h-40 w-full rounded-xl border border-input bg-transparent px-2.5 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30";

// Numbers are typed as text so a half-typed value is not lost; "" means no value.
type Draft = {
  narrative: string;
  metrics: { label: string; value: string; unit: string }[];
  charts: {
    title: string;
    series: { name: string; points: { label: string; value: string }[] }[];
  }[];
  roadmap: {
    workstream: string;
    item: string;
    start_week: string;
    end_week: string;
    owner: string;
  }[];
};

const show = (v: number | null) => (v == null ? "" : String(v));

function toDraft(e: ReportEdits): Draft {
  return {
    narrative: e.narrative,
    metrics: e.metrics.map((m) => ({
      label: m.label,
      value: show(m.value),
      unit: m.unit ?? "",
    })),
    charts: e.charts.map((c) => ({
      title: c.title,
      series: c.series.map((s) => ({
        name: s.name,
        points: s.points.map((p) => ({ label: p.label, value: show(p.value) })),
      })),
    })),
    roadmap: e.roadmap.map((r) => ({
      ...r,
      start_week: String(r.start_week),
      end_week: String(r.end_week),
    })),
  };
}

// null when a typed number is not a number.
function num(s: string): number | null | undefined {
  if (!s.trim()) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

function toEdits(d: Draft): ReportEdits | null {
  let bad = false;
  const n = (s: string) => {
    const v = num(s);
    if (v === undefined) bad = true;
    return v ?? null;
  };
  const out: ReportEdits = {
    narrative: d.narrative,
    metrics: d.metrics.map((m) => ({
      label: m.label,
      value: n(m.value),
      unit: m.unit.trim() || null,
    })),
    charts: d.charts.map((c) => ({
      title: c.title,
      series: c.series.map((s) => ({
        name: s.name,
        points: s.points.map((p) => ({ label: p.label, value: n(p.value) })),
      })),
    })),
    roadmap: d.roadmap.map((r) => ({
      ...r,
      start_week: n(r.start_week) ?? 0,
      end_week: n(r.end_week) ?? 0,
    })),
  };
  return bad ? null : out;
}

export function ReportEditor({
  runId,
  agencyId,
  baseVersion,
  initial,
}: {
  runId: string;
  agencyId: string;
  baseVersion: number;
  initial: ReportEdits;
}) {
  const t = useTranslations("reports.edit");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(() => toDraft(initial));
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  const set = (f: (d: Draft) => void) =>
    setDraft((prev) => {
      const next = structuredClone(prev);
      f(next);
      return next;
    });

  function submit() {
    setError(null);
    const edits = toEdits(draft);
    if (!edits) return setError("invalid_input");
    startTransition(async () => {
      const res = await saveReportEditsAction(
        locale,
        runId,
        baseVersion,
        edits,
      );
      if (!res.ok) return setError(res.error);
      router.push(`/app/${agencyId}/runs/${runId}/report`);
      router.refresh();
    });
  }

  return (
    <form
      className="flex flex-col gap-8"
      data-testid="report-editor"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <p className="text-sm text-muted-foreground">{t("note")}</p>

      <section className="flex flex-col gap-1.5">
        <Label htmlFor="edit-narrative">{t("narrative")}</Label>
        <textarea
          id="edit-narrative"
          className={textareaClass}
          data-testid="edit-narrative"
          maxLength={100000}
          dir={textDirection(draft.narrative)}
          value={draft.narrative}
          onChange={(e) => set((d) => void (d.narrative = e.target.value))}
        />
      </section>

      {draft.metrics.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">{t("figures")}</h2>
          {draft.metrics.map((m, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-[1fr_8rem_6rem]">
              <Input
                aria-label={t("label")}
                data-testid={`edit-metric-label-${i}`}
                dir={textDirection(m.label)}
                value={m.label}
                onChange={(e) =>
                  set((d) => void (d.metrics[i].label = e.target.value))
                }
              />
              <Input
                aria-label={t("value")}
                dir="ltr"
                inputMode="decimal"
                data-testid={`edit-metric-value-${i}`}
                value={m.value}
                onChange={(e) =>
                  set((d) => void (d.metrics[i].value = e.target.value))
                }
              />
              <Input
                aria-label={t("unit")}
                dir={textDirection(m.unit)}
                value={m.unit}
                onChange={(e) =>
                  set((d) => void (d.metrics[i].unit = e.target.value))
                }
              />
            </div>
          ))}
        </section>
      )}

      {draft.charts.map((c, ci) => (
        <section key={ci} className="flex flex-col gap-3">
          <Input
            aria-label={t("chartTitle")}
            className="font-semibold"
            dir={textDirection(c.title)}
            value={c.title}
            onChange={(e) =>
              set((d) => void (d.charts[ci].title = e.target.value))
            }
          />
          {c.series.map((s, si) => (
            <div key={si} className="flex flex-col gap-2 ps-3">
              <Input
                aria-label={t("seriesName")}
                dir={textDirection(s.name)}
                value={s.name}
                onChange={(e) =>
                  set(
                    (d) => void (d.charts[ci].series[si].name = e.target.value),
                  )
                }
              />
              {s.points.map((p, pi) => (
                <div key={pi} className="grid gap-2 sm:grid-cols-[1fr_8rem]">
                  <Input
                    aria-label={t("label")}
                    dir={textDirection(p.label)}
                    value={p.label}
                    onChange={(e) =>
                      set(
                        (d) =>
                          void (d.charts[ci].series[si].points[pi].label =
                            e.target.value),
                      )
                    }
                  />
                  <Input
                    aria-label={t("value")}
                    dir="ltr"
                    inputMode="decimal"
                    data-testid={`edit-point-${ci}-${si}-${pi}`}
                    value={p.value}
                    onChange={(e) =>
                      set(
                        (d) =>
                          void (d.charts[ci].series[si].points[pi].value =
                            e.target.value),
                      )
                    }
                  />
                </div>
              ))}
            </div>
          ))}
        </section>
      ))}

      {draft.roadmap.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">{t("roadmap")}</h2>
          {draft.roadmap.map((r, i) => (
            <div
              key={i}
              className="grid gap-2 sm:grid-cols-[1fr_2fr_5rem_5rem_1fr]"
            >
              <Input
                aria-label={t("workstream")}
                dir={textDirection(r.workstream)}
                value={r.workstream}
                onChange={(e) =>
                  set((d) => void (d.roadmap[i].workstream = e.target.value))
                }
              />
              <Input
                aria-label={t("item")}
                data-testid={`edit-roadmap-item-${i}`}
                dir={textDirection(r.item)}
                value={r.item}
                onChange={(e) =>
                  set((d) => void (d.roadmap[i].item = e.target.value))
                }
              />
              <Input
                aria-label={t("startWeek")}
                dir="ltr"
                inputMode="numeric"
                value={r.start_week}
                onChange={(e) =>
                  set((d) => void (d.roadmap[i].start_week = e.target.value))
                }
              />
              <Input
                aria-label={t("endWeek")}
                dir="ltr"
                inputMode="numeric"
                value={r.end_week}
                onChange={(e) =>
                  set((d) => void (d.roadmap[i].end_week = e.target.value))
                }
              />
              <Input
                aria-label={t("owner")}
                dir={textDirection(r.owner)}
                value={r.owner}
                onChange={(e) =>
                  set((d) => void (d.roadmap[i].owner = e.target.value))
                }
              />
            </div>
          ))}
        </section>
      )}

      {error && (
        <p
          role="alert"
          className="text-sm text-destructive"
          data-testid="edit-error"
        >
          {te(error)}
        </p>
      )}
      <Button
        type="submit"
        disabled={pending || !draft.narrative.trim()}
        data-testid="edit-save"
        className="self-start"
      >
        {t("save")}
      </Button>
    </form>
  );
}
