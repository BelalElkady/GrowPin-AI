"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { useDayFormat, useTimeFormat } from "@/components/posts/use-day-format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import { schedulePostAction } from "@/lib/posts/actions";
import type { PostDetail } from "@/lib/posts/queries";

// The post's date and time, on the agency's own clock. Changing them never asks for approval again.
// Keyed by the stored date and time where it is used, so a change from elsewhere shows.
export function PostSchedule({ post, zone, canEdit }: { post: PostDetail; zone: string; canEdit: boolean }) {
  const t = useTranslations("content");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const dayFormat = useDayFormat();
  const timeFormat = useTimeFormat();
  const [date, setDate] = useState(post.scheduledOn ?? "");
  const [time, setTime] = useState(post.scheduledTime ?? "");
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  const editable = canEdit && post.status !== "posted";
  const unchanged = date === (post.scheduledOn ?? "") && (date ? time : "") === (post.scheduledTime ?? "");

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await schedulePostAction(locale, post.id, date || null, (date && time) || null);
      if (res.ok) toast.success(t("saved"));
      else setError(res.error);
    });
  }

  return (
    <section className="flex flex-col gap-3 rounded-2xl border p-4" data-testid="post-schedule">
      <h2 className="font-semibold">{t("schedule")}</h2>
      {editable ? (
        <form onSubmit={onSubmit} className="flex flex-col gap-3">
          <div className="flex flex-col gap-2">
            <Label htmlFor="scheduleDate">{t("date")}</Label>
            <Input id="scheduleDate" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="scheduleTime">{t("time")}</Label>
            <Input id="scheduleTime" type="time" value={time} disabled={!date} onChange={(e) => setTime(e.target.value)} />
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {te(error)}
            </p>
          )}
          <Button type="submit" size="sm" variant="outline" disabled={pending || unchanged} data-testid="schedule-save">
            {t("saveDate")}
          </Button>
        </form>
      ) : (
        <p className="text-sm" data-testid="schedule-text">
          {post.scheduledOn ? dayFormat(post.scheduledOn, { weekday: "long", day: "numeric", month: "long" }) : t("noDate")}
          {post.scheduledTime && (
            <>
              {" · "}
              <bdi>{timeFormat(post.scheduledTime)}</bdi>
            </>
          )}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {t.rich("zoneHint", { zone, bdi: (chunks) => <bdi dir="ltr">{chunks}</bdi> })}
      </p>
    </section>
  );
}
