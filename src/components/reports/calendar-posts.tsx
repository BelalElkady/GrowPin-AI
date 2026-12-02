import { DownloadIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { textDirection } from "@/lib/i18n/direction";
import { hasPosts, monthlyMix, type CalendarEntry } from "@/lib/reports/calendar";
import { Bidi, Figures } from "./bidi";
import type { Audience } from "./origin-tag";

const monthName = (ym: string, language: string) =>
  new Intl.DateTimeFormat(language === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${ym}-01T00:00:00Z`),
  );
const dayName = (date: string, language: string) =>
  new Intl.DateTimeFormat(language === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );

// A piece of post copy in the language it is written in, whatever the page's language.
function Copy({ text, language, label }: { text: string | undefined; language: "ar" | "en"; label: string }) {
  if (!text) return null;
  return (
    <div className="flex flex-col gap-1" lang={language} dir={language === "ar" ? "rtl" : "ltr"}>
      <h5 className="text-[11px] font-semibold text-muted-foreground">{label}</h5>
      <p className="whitespace-pre-wrap text-start text-sm leading-relaxed">
        <Figures text={text} />
      </p>
    </div>
  );
}

// A note in the report's own language: pillar, format, design direction.
function Note({ title, text }: { title: string; text: string | undefined }) {
  if (!text) return null;
  return (
    <div className="flex flex-col gap-1">
      <h5 className="text-[11px] font-semibold text-muted-foreground">{title}</h5>
      <p className="whitespace-pre-wrap text-sm leading-relaxed" dir={textDirection(text)}>
        <Figures text={text} />
      </p>
    </div>
  );
}

function Post({ item, language, open }: { item: CalendarEntry; language: string; open: boolean }) {
  const t = useTranslations("reports.posts");
  return (
    <details className="break-inside-avoid rounded-lg border bg-background" open={open} data-testid="report-post">
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 p-3 text-sm">
        <span className="font-semibold">{dayName(item.date, language)}</span>
        {item.category && (
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${item.category === "lead_generation" ? "bg-primary text-primary-foreground" : "border"}`}
            data-testid="report-post-category"
          >
            {t(item.category === "lead_generation" ? "leadGeneration" : "engagement")}
          </span>
        )}
        {item.pillar && <Bidi className="text-xs text-muted-foreground" text={item.pillar} />}
        <Bidi className="basis-full font-medium" text={item.topic} />
      </summary>
      <div className="flex flex-col gap-4 border-t p-3">
        <Note title={t("format")} text={[item.format, item.channel].filter(Boolean).join(" · ")} />
        <div className="grid gap-4 md:grid-cols-2">
          <Copy language="ar" label={`${t("onScreen")} · ${t("arabic")}`} text={item.on_screen_ar} />
          <Copy language="en" label={`${t("onScreen")} · ${t("english")}`} text={item.on_screen_en} />
          <Copy language="ar" label={`${t("social")} · ${t("arabic")}`} text={item.caption_social_ar} />
          <Copy language="en" label={`${t("social")} · ${t("english")}`} text={item.caption_social_en} />
          <Copy language="ar" label={`${t("linkedin")} · ${t("arabic")}`} text={item.caption_linkedin_ar} />
          <Copy language="en" label={`${t("linkedin")} · ${t("english")}`} text={item.caption_linkedin_en} />
          <Copy language="ar" label={`${t("hashtags")} · ${t("arabic")}`} text={item.hashtags_ar} />
          <Copy language="en" label={`${t("hashtags")} · ${t("english")}`} text={item.hashtags_en} />
        </div>
        <Note title={t("cta")} text={item.cta} />
        {item.pinned_comment_ar && <Copy language="ar" label={t("pinned")} text={item.pinned_comment_ar} />}
        {item.pinned_comment_en && <Copy language="en" label={t("pinned")} text={item.pinned_comment_en} />}
        <Note title={t("designer")} text={item.visual_direction} />
        <Copy language="en" label={t("prompt")} text={item.image_prompt} />
        <Note title={t("ratio")} text={item.aspect_ratio} />
      </div>
    </details>
  );
}

// A content calendar's written posts, month by month, with the mix of what they are for. Reports
// from before posts were written have none, and show only the month grid.
export function CalendarPosts({
  items,
  audience = "agency",
  downloadHref,
  appLocale,
}: {
  items: CalendarEntry[];
  audience?: Audience;
  downloadHref?: string;
  // The app's language, which the download link keeps even when the report reads in another.
  appLocale?: Locale;
}) {
  const t = useTranslations("reports.posts");
  const language = useLocale();
  if (!hasPosts(items)) return null;
  const sorted = [...items].sort((a, b) => a.date.localeCompare(b.date));
  const months = monthlyMix(sorted);
  return (
    <section className="flex flex-col gap-4 rounded-lg border bg-card p-4" data-testid="report-posts">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">
          {t("title")} <span className="font-normal text-muted-foreground">· {t("count", { count: items.length })}</span>
        </h2>
        {downloadHref && (
          <Link href={downloadHref} locale={appLocale} className="flex items-center gap-1.5 text-sm font-medium underline underline-offset-4" data-testid="report-posts-download">
            <DownloadIcon className="size-4" aria-hidden />
            {t("download")}
          </Link>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full max-w-2xl text-sm" data-testid="report-posts-mix">
          <caption className="sr-only">{t("mix")}</caption>
          <thead className="text-xs text-muted-foreground">
            <tr>
              {[t("month"), t("engagement"), t("leadGeneration"), t("total")].map((h) => (
                <th key={h} className="p-1.5 text-start font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {months.map((m) => (
              <tr key={m.month} className="border-t">
                <td className="p-1.5">{monthName(m.month, language)}</td>
                <td className="p-1.5 tabular-nums">{m.engagement}</td>
                <td className="p-1.5 tabular-nums">{m.leadGeneration}</td>
                <td className="p-1.5 font-semibold tabular-nums">{m.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {months.map((m) => (
        <div key={m.month} className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">{monthName(m.month, language)}</h3>
          {sorted
            .filter((i) => i.date.startsWith(m.month))
            .map((i, k) => (
              // A client reads, prints and exports the page as it is, so every post is open there.
              <Post key={`${i.date}-${k}`} item={i} language={language} open={audience === "client"} />
            ))}
        </div>
      ))}
    </section>
  );
}
