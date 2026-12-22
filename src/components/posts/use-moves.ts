"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useOptimistic, useState, useTransition } from "react";
import { toast } from "sonner";
import { useDayFormat } from "@/components/posts/use-day-format";
import type { Locale } from "@/i18n/routing";
import { schedulePostAction } from "@/lib/posts/actions";
import type { PostSummary } from "@/lib/posts/queries";

// A moved post shows on its new day at once, and goes back if the move is refused.
export function useMoves(posts: PostSummary[]) {
  const locale = useLocale() as Locale;
  const t = useTranslations("content");
  const te = useTranslations("errors");
  const dayFormat = useDayFormat();
  const [, startTransition] = useTransition();
  const [shown, showMove] = useOptimistic(posts, (all, move: { id: string; on: string }) =>
    all.map((p) => (p.id === move.id ? { ...p, scheduledOn: move.on } : p)),
  );
  // A card moved from its menu is drawn anew on the other day, which drops the keyboard's place.
  const [refocus, setRefocus] = useState<string | null>(null);
  const refocusOn = shown.find((p) => p.id === refocus)?.scheduledOn;
  useEffect(() => {
    if (!refocus) return;
    // After the closed dialog has tidied up, and only if nothing else has the focus by then.
    const timer = setTimeout(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      // The month and the phone's list are both in the page; one of them is hidden.
      [...document.querySelectorAll<HTMLElement>(`[data-post-menu="${refocus}"]`)].find((el) => el.getClientRects().length > 0)?.focus();
    });
    return () => clearTimeout(timer);
  }, [refocus, refocusOn]);

  const move = (id: string, on: string, fromMenu = false) => {
    const post = shown.find((p) => p.id === id);
    if (!post || post.status === "posted" || post.scheduledOn === on) return;
    setRefocus(fromMenu ? id : null);
    startTransition(async () => {
      showMove({ id, on });
      const res = await schedulePostAction(locale, id, on, post.scheduledTime);
      if (res.ok) toast.success(t("moved", { date: dayFormat(on, { day: "numeric", month: "long" }) }));
      else toast.error(te(res.error));
    });
  };
  return { posts: shown, move };
}

export type Move = ReturnType<typeof useMoves>["move"];
