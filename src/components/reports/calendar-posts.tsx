import { useLocale, useTranslations } from "next-intl";
import { textDirection } from "@/lib/i18n/direction";
import { hasPosts, monthlyMix, type CalendarEntry } from "@/lib/reports/calendar";
import { entryParts, isChannel, limitIssues, partPieces, type EntryPart, type LimitIssue } from "@/lib/reports/channels";
import { Bidi, Figures } from "./bidi";
import { Narrative } from "./narrative";
import type { Audience } from "./origin-tag";

const monthName = (ym: string, language: string) =>
  new Intl.DateTimeFormat(language === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${ym}-01T00:00:00Z`),
  );
export const dayName = (date: string, language: string) =>
  new Intl.DateTimeFormat(language === "ar" ? "ar-EG-u-nu-latn" : "en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );

const valueOf = (item: CalendarEntry, field: string) => String((item as Record<string, unknown>)[field] ?? "").trim();

// A part's name as the channel calls it, with its language when it has one.
export function usePartLabel(channel: string | undefined) {
  const t = useTranslations("reports.posts");
  return (p: EntryPart) => {
    const own = `channelPart.${channel}.${p.part}`;
    const name = channel && t.has(own) ? t(own) : t(`part.${p.part}`);
    return p.language ? `${name} · ${t(p.language === "ar" ? "arabic" : "english")}` : name;
  };
}

function OverLimit({ issues }: { issues: LimitIssue[] }) {
  const t = useTranslations("reports.posts");
  return issues.map((i, k) => (
    <p key={k} className="text-xs font-medium text-amber-800 dark:text-amber-300" data-testid="post-limit">
      {t("limit", { got: i.got, max: i.min && i.got < i.min ? `${i.min}–${i.max}` : i.max, unit: t(`units.${i.unit}`) })}
    </p>
  ));
}

// Each hashtag on its own, so an English one among Arabic text keeps its # in front.
function Tags({ text }: { text: string }) {
  return text.split(/(\s+)/).map((s, i) => (s.trim() ? <bdi key={i}>{s}</bdi> : s));
}

// A piece of post copy in the language it is written in, whatever the page's language.
export function Copy({ text, language, label, channel, part }: { text: string; language: "ar" | "en"; label: string; channel?: string; part: string }) {
  // A thread, a script or the text of a snap story reads as numbered posts, scenes or snaps.
  const list = partPieces(channel, part, text);
  return (
    <div className="flex flex-col gap-1" lang={language} dir={language === "ar" ? "rtl" : "ltr"}>
      <h5 className="text-xs font-semibold text-muted-foreground">{label}</h5>
      {list.length > 1 ? (
        <ol className="flex list-decimal flex-col gap-2 ps-5 text-start text-sm leading-relaxed">
          {list.map((p, i) => (
            <li key={i} className="whitespace-pre-wrap">
              <Figures text={p} />
            </li>
          ))}
        </ol>
      ) : (
        <p className="whitespace-pre-wrap text-start text-sm leading-relaxed">
          {part === "hashtags" ? <Tags text={text} /> : <Figures text={text} />}
        </p>
      )}
    </div>
  );
}

// A note in the report's own language: pillar, format, design direction.
export function Note({ title, text }: { title: string; text: string | undefined }) {
  if (!text) return null;
  return (
    <div className="flex flex-col gap-1">
      <h5 className="text-xs font-semibold text-muted-foreground">{title}</h5>
      <p className="align-page whitespace-pre-wrap text-sm leading-relaxed" dir={textDirection(text)}>
        <Figures text={text} />
      </p>
    </div>
  );
}

function Category({ item }: { item: CalendarEntry }) {
  const t = useTranslations("reports.posts");
  if (!item.category) return null;
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-xs font-semibold ${item.category === "lead_generation" ? "bg-primary text-primary-foreground" : "border"}`}
      data-testid="report-post-category"
    >
      {t(item.category === "lead_generation" ? "leadGeneration" : "engagement")}
    </span>
  );
}

function Summary({ item, language, children }: { item: CalendarEntry; language: string; children?: React.ReactNode }) {
  return (
    <summary className="flex cursor-pointer flex-wrap items-center gap-2 p-3 text-sm">
      <span className="font-semibold">{dayName(item.date, language)}</span>
      <Category item={item} />
      {item.pillar && <Bidi className="text-xs text-muted-foreground" text={item.pillar} />}
      {children}
    </summary>
  );
}

function Parts({ item, parts }: { item: CalendarEntry; parts: EntryPart[] }) {
  const channel = item.channel_key;
  const label = usePartLabel(channel);
  const issues = isChannel(channel) ? limitIssues(channel, item) : [];
  const written = parts.filter((p) => p.language);
  const notes = parts.filter((p) => !p.language);
  return (
    <>
      <div className="grid gap-4 md:grid-cols-2">
        {written.map((p) => (
          <div key={p.field} className="flex flex-col gap-1">
            <Copy text={valueOf(item, p.field)} language={p.language!} label={label(p)} channel={channel} part={p.part} />
            <OverLimit issues={issues.filter((i) => i.field === p.field)} />
          </div>
        ))}
      </div>
      {notes.map((p) =>
        // An image prompt is written in English whatever the report's language.
        p.part === "image_prompt" ? (
          <Copy key={p.field} text={valueOf(item, p.field)} language="en" label={label(p)} part={p.part} />
        ) : (
          <Note key={p.field} title={label(p)} text={valueOf(item, p.field)} />
        ),
      )}
    </>
  );
}

function Post({ item, language, open }: { item: CalendarEntry; language: string; open: boolean }) {
  const t = useTranslations("reports.posts");
  return (
    <details className="break-inside-avoid rounded-lg border bg-background" open={open} data-testid="report-post">
      <Summary item={item} language={language}>
        <Bidi className="basis-full font-medium" text={item.topic} />
      </Summary>
      <div className="flex flex-col gap-4 border-t p-3">
        <Note title={t("format")} text={[item.format, item.channel].filter(Boolean).join(" · ")} />
        <Parts item={item} parts={entryParts(item)} />
      </div>
    </details>
  );
}

// A blog article: what it is about in the summary, the article itself inside, each language on its own.
function Article({ item, language, open }: { item: CalendarEntry; language: string; open: boolean }) {
  const t = useTranslations("reports.posts");
  const label = usePartLabel(item.channel_key);
  const issues = limitIssues("blog", item);
  const written = (["ar", "en"] as const).filter((l) => valueOf(item, `title_${l}`) || valueOf(item, `body_${l}`));
  const head = (["focus_keyword", "meta_description", "slug"] as const);
  return (
    <details className="rounded-lg border bg-background" open={open} data-testid="report-article">
      <Summary item={item} language={language}>
        {written.length ? (
          written.map((l) => (
            <span key={l} className="basis-full font-medium" lang={l} dir={l === "ar" ? "rtl" : "ltr"}>
              <Figures text={valueOf(item, `title_${l}`) || item.topic} />
            </span>
          ))
        ) : (
          <Bidi className="basis-full font-medium" text={item.topic} />
        )}
      </Summary>
      <div className="flex flex-col gap-6 border-t p-3">
        <Note title={t("format")} text={item.format} />
        {written.map((l) => (
          <article key={l} className="flex flex-col gap-4" lang={l} dir={l === "ar" ? "rtl" : "ltr"}>
            {head.map((part) => {
              const field = `${part}_${l}`;
              const text = valueOf(item, field);
              return text ? (
                <div key={part} className="flex flex-col gap-1">
                  <Copy text={text} language={l} label={label({ field, part, language: l })} part={part} />
                  <OverLimit issues={issues.filter((i) => i.field === field)} />
                </div>
              ) : null;
            })}
            {valueOf(item, `body_${l}`) && <Narrative text={valueOf(item, `body_${l}`)} testId="article-body" />}
          </article>
        ))}
        <Parts item={item} parts={entryParts(item).filter((p) => !p.language)} />
      </div>
    </details>
  );
}

// A content calendar's written posts, month by month, with the mix of what they are for. Reports
// from before posts were written have none, and show only the month grid.
export function CalendarPosts({
  items,
  audience = "agency",
  actions,
}: {
  items: CalendarEntry[];
  audience?: Audience;
  // What the agency can do with the posts, such as downloading them.
  actions?: React.ReactNode;
}) {
  const t = useTranslations("reports.posts");
  const language = useLocale();
  if (!hasPosts(items)) return null;
  const sorted = [...items].sort((a, b) => a.date.localeCompare(b.date));
  const months = monthlyMix(sorted);
  const articles = sorted.every((i) => i.channel_key === "blog");
  return (
    <section className="flex flex-col gap-4 rounded-lg border bg-card p-4" data-testid="report-posts">
      <h2 className="text-sm font-semibold">
        {t("title")} <span className="font-normal text-muted-foreground">· {t(articles ? "countArticles" : "count", { count: items.length })}</span>
      </h2>
      {actions}
      <div className="overflow-x-auto" tabIndex={0} role="group" aria-label={t("mix")}>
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
            .map((i, k) => {
              const Card = i.channel_key === "blog" ? Article : Post;
              // A client reads, prints and exports the page as it is, so every post is open there.
              return <Card key={`${i.date}-${k}`} item={i} language={language} open={audience === "client"} />;
            })}
        </div>
      ))}
    </section>
  );
}
