"use client";

import { CalendarPlusIcon } from "lucide-react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Bidi } from "@/components/reports/bidi";
import { dayName } from "@/components/reports/calendar-posts";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import { getDirection } from "@/lib/i18n/direction";
import { addCalendarPostsAction } from "@/lib/posts/actions";

type Props = {
  runId: string;
  // The run's saved calendar, in its own order: a post is named by its place in it, from 1.
  entries: { date: string; topic: string }[];
  qaVerdict: string | null;
  // Which of the run's calendars these entries are.
  version: number;
  added: number[];
  earlierVersion: number;
  // The project's Content board, already with its language.
  boardHref: string;
};

// Turns a finished calendar's entries into draft posts.
export function AddFromCalendar(props: Props) {
  const t = useTranslations("reports.addPosts");
  // An Arabic report speaks Arabic in the English app too, and the dialog is drawn outside it.
  const locale = useLocale() as Locale;
  const [open, setOpen] = useState(false);
  // A calendar that passed its check goes to the board by itself: there is nothing more to add.
  if (props.entries.every((_, i) => props.added.includes(i + 1)))
    return (
      <p className="text-sm text-muted-foreground" data-testid="calendar-on-board">
        {t("onBoard")}{" "}
        <Link href={props.boardHref} className="underline underline-offset-4">
          {t("openBoard")}
        </Link>
      </p>
    );
  return (
    <>
      <Button type="button" className="self-start" onClick={() => setOpen(true)} data-testid="calendar-add-open">
        <CalendarPlusIcon aria-hidden />
        {t("open")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg" dir={getDirection(locale)} lang={locale} data-testid="calendar-add">
          <DialogHeader>
            <DialogTitle>{t("title")}</DialogTitle>
            <DialogDescription>{t("hint")}</DialogDescription>
          </DialogHeader>
          {/* Mounted only while open, so every post not yet added starts ticked. */}
          {open && <AddForm {...props} onDone={() => setOpen(false)} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function AddForm({ runId, entries, qaVerdict, version, added, earlierVersion, onDone }: Props & { onDone: () => void }) {
  const t = useTranslations("reports.addPosts");
  const ts = useTranslations("share");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const [unticked, setUnticked] = useState<number[]>([]);
  const [override, setOverride] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  const needsOverride = qaVerdict !== "pass";
  // The run holds another calendar than the one listed here: only reading the page again helps.
  const stale = error === "report_conflict";
  const chosen = entries.map((_, i) => i + 1).filter((p) => !added.includes(p) && !unticked.includes(p));

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await addCalendarPostsAction(locale, runId, version, chosen, override);
      if (!res.ok) return setError(res.error);
      toast.success(t("done", { count: res.data.count }));
      onDone();
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex min-w-0 flex-col gap-4">
      {earlierVersion > 0 && (
        <p className="text-sm text-muted-foreground" data-testid="calendar-add-earlier">
          {t("earlier", { count: earlierVersion })}
        </p>
      )}
      <ul className="flex max-h-[45vh] flex-col gap-1 overflow-y-auto">
        {entries.map((entry, i) => {
          const position = i + 1;
          const isAdded = added.includes(position);
          return (
            <li key={position} data-testid="calendar-add-post" data-date={entry.date}>
              <label className="flex items-start gap-2 rounded-lg p-2 hover:bg-muted/60">
                <input
                  type="checkbox"
                  className="mt-1"
                  disabled={isAdded}
                  checked={isAdded || !unticked.includes(position)}
                  onChange={(e) => setUnticked(e.target.checked ? unticked.filter((p) => p !== position) : [...unticked, position])}
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-xs text-muted-foreground" data-testid="calendar-add-date">{dayName(entry.date, locale)}</span>
                  {/* A block of its own, so a Latin topic in an Arabic list still starts where its date does. */}
                  <span data-testid="calendar-add-topic">
                    <Bidi className="break-words" text={entry.topic} />
                  </span>
                </span>
                {isAdded && <span className="rounded-full border px-2 py-0.5 text-[11px] font-semibold">{t("added")}</span>}
              </label>
            </li>
          );
        })}
      </ul>
      {needsOverride && (
        <div className="rounded-lg border border-amber-500/50 p-3 text-sm" data-testid="calendar-add-warning">
          <p className="mb-2">{qaVerdict === "not_checked" ? ts("notCheckedWarning") : t("overrideWarning")}</p>
          <label className="flex items-center gap-2">
            <input type="checkbox" data-testid="calendar-add-override" checked={override} onChange={(e) => setOverride(e.target.checked)} />
            {t("overrideConfirm")}
          </label>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive" data-testid="calendar-add-error">
          {stale ? t("changed") : te(error)}
        </p>
      )}
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            {tc("cancel")}
          </Button>
        </DialogClose>
        {stale ? (
          <Button type="button" onClick={() => window.location.reload()} data-testid="calendar-add-reload">
            {t("reload")}
          </Button>
        ) : (
          <Button type="submit" disabled={pending || chosen.length === 0 || (needsOverride && !override)} data-testid="calendar-add-submit">
            {t("submit", { count: chosen.length })}
          </Button>
        )}
      </DialogFooter>
    </form>
  );
}
