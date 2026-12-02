"use client";

import { useTranslations } from "next-intl";
import { Checkbox } from "@/components/ui/checkbox";
import {
  calendarOptions,
  LENGTHS,
  PER_WEEK,
  PLATFORMS,
  POST_LANGUAGES,
  postCount,
  type CalendarOptions,
} from "@/lib/reports/calendar-options";

// The answers as they are being given. Nothing required is chosen in advance, so each is a choice
// the person made; the extras that cost more start switched off.
export type CalendarDraft = Omit<CalendarOptions, "length" | "per_week" | "language"> & {
  length: CalendarOptions["length"] | null;
  per_week: CalendarOptions["per_week"] | null;
  language: CalendarOptions["language"] | null;
};

export const EMPTY_CALENDAR: CalendarDraft = {
  platforms: [],
  length: null,
  per_week: null,
  language: null,
  designer_notes: false,
  image_prompts: false,
  summary: false,
  review: true,
};

// The finished answers, or null while a required one is missing.
export function completeCalendar(draft: CalendarDraft): CalendarOptions | null {
  const p = calendarOptions.safeParse(draft);
  return p.success ? p.data : null;
}

const chip =
  "flex cursor-pointer items-center gap-2 rounded-full border bg-card px-3 py-1.5 text-sm transition-colors has-checked:border-primary has-checked:bg-primary/8 has-focus-visible:ring-3 has-focus-visible:ring-ring/50";

function Choice<T extends string | number>({
  name,
  legend,
  values,
  value,
  label,
  onChange,
}: {
  name: string;
  legend: string;
  values: readonly T[];
  value: T | null;
  label: (v: T) => string;
  onChange: (v: T) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {values.map((v) => (
          <label key={v} className={chip} data-testid={`cal-${name}-${v}`}>
            <input type="radio" name={`cal-${name}`} checked={value === v} onChange={() => onChange(v)} className="accent-primary" />
            {label(v)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const SWITCHES = ["designer_notes", "image_prompts", "summary", "review"] as const;

export function CalendarQuestions({ draft, onChange }: { draft: CalendarDraft; onChange: (d: CalendarDraft) => void }) {
  const t = useTranslations("runs.calendar");
  const set = (patch: Partial<CalendarDraft>) => onChange({ ...draft, ...patch });
  const count = draft.length && draft.per_week ? postCount({ length: draft.length, per_week: draft.per_week }) : null;

  return (
    <div className="flex flex-col gap-4 rounded-2xl border p-3" data-testid="calendar-questions">
      <p className="text-xs text-muted-foreground">{t("intro")}</p>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">{t("platforms")}</legend>
        <div className="flex flex-wrap gap-2">
          {PLATFORMS.map((p) => (
            <label key={p} className={chip} data-testid={`cal-platform-${p}`}>
              <input
                type="checkbox"
                checked={draft.platforms.includes(p)}
                onChange={(e) => set({ platforms: e.target.checked ? [...draft.platforms, p] : draft.platforms.filter((x) => x !== p) })}
                className="accent-primary"
              />
              {t(`platform.${p}`)}
            </label>
          ))}
        </div>
      </fieldset>
      <Choice name="length" legend={t("length")} values={LENGTHS} value={draft.length} label={(v) => t(`lengths.${v}`)} onChange={(length) => set({ length })} />
      <Choice name="perweek" legend={t("perWeek")} values={PER_WEEK} value={draft.per_week} label={(v) => t("posts", { count: v })} onChange={(per_week) => set({ per_week })} />
      <Choice name="language" legend={t("language")} values={POST_LANGUAGES} value={draft.language} label={(v) => t(`languages.${v}`)} onChange={(language) => set({ language })} />
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{t("extras")}</legend>
        <p className="text-xs text-muted-foreground">{t("extrasHint")}</p>
        {SWITCHES.map((k) => (
          <label key={k} className="flex items-start gap-2 text-sm">
            <Checkbox className="mt-0.5" checked={draft[k]} onCheckedChange={(v) => set({ [k]: v === true })} data-testid={`cal-${k}`} />
            <span className="flex flex-col">
              <span>{t(`switch.${k}.title`)}</span>
              <span className="text-xs text-muted-foreground">{t(`switch.${k}.hint`)}</span>
            </span>
          </label>
        ))}
        {!draft.review && (
          <p className="text-xs text-amber-700 dark:text-amber-300" data-testid="cal-no-review">
            {t("noReview")}
          </p>
        )}
      </fieldset>
      <p className="text-sm font-semibold" aria-live="polite" data-testid="cal-count">
        {completeCalendar(draft) && count ? t("willWrite", { count }) : t("answerAll")}
      </p>
    </div>
  );
}
