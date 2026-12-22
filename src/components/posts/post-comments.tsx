"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import { textDirection } from "@/lib/i18n/direction";
import { addCommentAction } from "@/lib/posts/actions";
import type { PostComment } from "@/lib/posts/queries";

// The team's own notes on a post. The client never sees them.
export function PostComments({ postId, comments, zone, canEdit }: { postId: string; comments: PostComment[]; zone: string; canEdit: boolean }) {
  const t = useTranslations("content.comments");
  const te = useTranslations("errors");
  const format = useFormatter();
  const locale = useLocale() as Locale;
  const [body, setBody] = useState("");
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await addCommentAction(locale, postId, body);
      if (res.ok) setBody("");
      else setError(res.error);
    });
  }

  return (
    <section className="flex flex-col gap-3 rounded-2xl border p-4" data-testid="post-comments">
      <h2 className="font-semibold">{t("title")}</h2>
      <p className="text-xs text-muted-foreground">{t("hint")}</p>
      {comments.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {comments.map((c) => (
            <li key={c.id} className="flex flex-col gap-0.5 border-s-2 ps-3 text-sm" data-testid="post-comment">
              <p className="text-xs text-muted-foreground">
                <bdi className="font-semibold text-foreground">{c.authorName || t("formerMember")}</bdi>{" "}
                {format.dateTime(new Date(c.createdAt), { dateStyle: "medium", timeStyle: "short", timeZone: zone })}
              </p>
              <p dir={textDirection(c.body)} className="align-page whitespace-pre-wrap break-words">
                {c.body}
              </p>
            </li>
          ))}
        </ul>
      )}
      {canEdit && (
        <form onSubmit={onSubmit} className="flex flex-col gap-2">
          <textarea
            aria-label={t("label")}
            placeholder={t("label")}
            dir={textDirection(body)}
            rows={3}
            maxLength={4000}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            data-testid="comment-body"
            className="w-full rounded-xl border border-input bg-transparent px-3.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
          />
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {te(error)}
            </p>
          )}
          <Button type="submit" size="sm" variant="outline" className="self-end" disabled={pending || !body.trim()} data-testid="comment-add">
            {t("add")}
          </Button>
        </form>
      )}
    </section>
  );
}
