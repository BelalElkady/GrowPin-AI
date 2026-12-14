"use client";

import { useTranslations } from "next-intl";
import { Checkbox } from "@/components/ui/checkbox";
import { textDirection } from "@/lib/i18n/direction";
import { completeCalendar, withChannel, type CalendarDraft } from "@/lib/reports/calendar-draft";
import {
  ARTICLE_LENGTHS,
  ARTICLES_PER_WEEK,
  AUDIENCE_MAX,
  LENGTHS,
  PER_WEEK,
  POST_LANGUAGES,
  postCount,
} from "@/lib/reports/calendar-options";
import { CHANNELS, type Channel } from "@/lib/reports/channels";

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

// Channels whose picture is a cover or thumbnail rather than the post itself.
const VIDEO: readonly Channel[] = ["tiktok", "snapchat", "youtube"];

// The channel is asked first; the other questions are the ones that channel needs.
export function CalendarQuestions({ draft, onChange }: { draft: CalendarDraft; onChange: (d: CalendarDraft) => void }) {
  const t = useTranslations("runs.calendar");
  const set = (patch: Partial<CalendarDraft>) => onChange({ ...draft, ...patch });
  const channel = draft.channel;
  const blog = channel === "blog";
  const count = draft.length && draft.per_week ? postCount({ length: draft.length, per_week: draft.per_week }) : null;
  const switches = ["designer_notes", "image_prompts", "summary", "review"] as const;
  const picture = blog ? "featured_image" : channel && VIDEO.includes(channel) ? "cover_prompts" : "image_prompts";

  return (
    <div className="flex flex-col gap-4 rounded-2xl border p-3" data-testid="calendar-questions">
      <p className="text-xs text-muted-foreground">{t("intro")}</p>
      <Choice name="channel" legend={t("channelLabel")} values={CHANNELS} value={channel} label={(c) => t(`channel.${c}`)} onChange={(c) => onChange(withChannel(draft, c))} />
      {channel && (
        <>
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">{t("audience")}</span>
            <textarea
              className="min-h-16 w-full rounded-xl border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              maxLength={AUDIENCE_MAX}
              dir={textDirection(draft.audience)}
              value={draft.audience}
              onChange={(e) => set({ audience: e.target.value })}
              placeholder={t(`audienceHint.${channel}`)}
              data-testid="cal-audience"
            />
          </label>
          <Choice name="length" legend={t("length")} values={LENGTHS} value={draft.length} label={(v) => t(`lengths.${v}`)} onChange={(length) => set({ length })} />
          <Choice
            name="perweek"
            legend={blog ? t("articlesPerWeek") : t("perWeek")}
            values={blog ? ARTICLES_PER_WEEK : PER_WEEK}
            value={draft.per_week}
            label={(v) => t(blog ? "articles" : "posts", { count: v })}
            onChange={(per_week) => set({ per_week })}
          />
          {blog && (
            <Choice name="articlelength" legend={t("articleLength")} values={ARTICLE_LENGTHS} value={draft.article_length} label={(v) => t(`articleLengths.${v}`)} onChange={(article_length) => set({ article_length })} />
          )}
          <Choice name="language" legend={t("language")} values={POST_LANGUAGES} value={draft.language} label={(v) => t(`languages.${v}`)} onChange={(language) => set({ language })} />
          {blog && draft.language === "both" && (
            <p className="text-xs text-amber-700 dark:text-amber-300" data-testid="cal-both-cost">
              {t("bothCost")}
            </p>
          )}
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">{t("extras")}</legend>
            <p className="text-xs text-muted-foreground">{t("extrasHint")}</p>
            {switches
              .filter((k) => !(blog && k === "designer_notes"))
              .map((k) => {
                const key = k === "image_prompts" ? picture : k;
                return (
                  <label key={k} className="flex items-start gap-2 text-sm">
                    <Checkbox className="mt-0.5" checked={draft[k]} onCheckedChange={(v) => set({ [k]: v === true })} data-testid={`cal-${k}`} />
                    <span className="flex flex-col">
                      <span>{t(`switch.${key}.title`)}</span>
                      <span className="text-xs text-muted-foreground">{t(`switch.${key}.hint`)}</span>
                    </span>
                  </label>
                );
              })}
            {!draft.review && (
              <p className="text-xs text-amber-700 dark:text-amber-300" data-testid="cal-no-review">
                {t("noReview")}
              </p>
            )}
          </fieldset>
        </>
      )}
      <p className="text-sm font-semibold" aria-live="polite" data-testid="cal-count">
        {completeCalendar(draft) && count ? t(blog ? "willWriteArticles" : "willWrite", { count }) : t("answerAll")}
      </p>
    </div>
  );
}
