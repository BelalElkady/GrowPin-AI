"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useDayFormat, useTimeFormat } from "@/components/posts/use-day-format";
import type { PostVersion } from "@/lib/approvals/queries";
import { textDirection } from "@/lib/i18n/direction";
import type { PostDetail } from "@/lib/posts/queries";

type Planned = Pick<PostVersion, "scheduledOn" | "scheduledTime">;

// A day and time on the agency's own clock.
function usePlanned() {
  const t = useTranslations("approvals.history");
  const dayFormat = useDayFormat();
  const timeFormat = useTimeFormat();
  return (p: Planned) => (p.scheduledOn ? [dayFormat(p.scheduledOn, { weekday: "short", day: "numeric", month: "short" }), p.scheduledTime && timeFormat(p.scheduledTime)].filter(Boolean).join(" · ") : t("noDate"));
}

// Moving a post's date asks for no new approval, so the team is told when the client saw another one.
export function DateChangedNote({ post, version }: { post: PostDetail; version: PostVersion | undefined }) {
  const t = useTranslations("approvals.history");
  const planned = usePlanned();
  const shown = post.status === "with_client" || post.status === "approved" || post.status === "posted";
  if (!shown || !version || (version.scheduledOn === post.scheduledOn && version.scheduledTime === post.scheduledTime)) return null;
  return (
    <p className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm" data-testid="post-date-changed">
      {/* An approval recorded without a link: nobody was shown a date. */}
      {t(version.linkId ? "dateChanged" : "dateChangedRecorded", { date: planned(version) })}
    </p>
  );
}

const HOW = { waiting: "waiting", withdrawn: "withdrawn", expired: "expired", approved: "approvedLink", changes: "changesLink" } as const;

// Every version the client was sent or approved, and what became of it.
export function PostHistory({ versions, zone }: { versions: PostVersion[]; zone: string }) {
  const t = useTranslations("approvals.history");
  const tc = useTranslations("content.comments");
  const format = useFormatter();
  const planned = usePlanned();
  if (versions.length === 0) return null;
  return (
    <section className="flex flex-col gap-3 rounded-2xl border p-4" data-testid="post-history">
      <h2 className="font-semibold">{t("title")}</h2>
      <ol className="flex flex-col gap-3">
        {versions.map((v) => (
          <li key={v.number} className="flex flex-col gap-0.5 border-s-2 ps-3 text-sm" data-testid="post-version">
            <p className="text-xs text-muted-foreground">
              <span className="font-semibold text-foreground">{t("version", { number: v.number })}</span>{" "}
              {format.dateTime(new Date(v.decidedAt ?? v.createdAt), { dateStyle: "medium", timeStyle: "short", timeZone: zone })}
            </p>
            <p>
              {t.rich(v.via === "recorded" ? "recorded" : HOW[v.outcome], {
                name: (v.via === "recorded" ? v.recordedBy || tc("formerMember") : v.contactName) ?? "",
                bdi: (chunks) => <bdi>{chunks}</bdi>,
              })}
            </p>
            {v.note && (
              <p dir={textDirection(v.note)} className="align-page whitespace-pre-wrap wrap-anywhere rounded-lg bg-muted/50 px-2.5 py-1.5">
                {v.note}
              </p>
            )}
            <p className="text-xs text-muted-foreground">{t("planned", { date: planned(v) })}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
