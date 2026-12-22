"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { SendDialog, type SendRequest } from "@/components/approvals/send-dialog";
import { MonthView } from "@/components/posts/month-view";
import type { BoardProps } from "@/components/posts/post-card";
import { PostList } from "@/components/posts/post-list";
import { Button } from "@/components/ui/button";
import { POSTS_PER_LINK } from "@/lib/approvals/validate";
import { sendable } from "@/lib/posts/content";
import type { PostSummary } from "@/lib/posts/queries";

// The month or the list, with ticks on the posts that can go to a client. Ticked posts are kept while
// moving between months, so one link can hold posts of several.
export function PostBoard({ view, ...board }: BoardProps & { view: "month" | "list" }) {
  const t = useTranslations("approvals");
  const [ticked, setTicked] = useState<PostSummary[]>([]);
  const [request, setRequest] = useState<SendRequest | null>(null);
  // Each stays as it was when it was ticked, its edit number too: that is what the person looked at. If
  // the board reads itself again and the text is another one, sending says so. One that can no longer
  // be sent drops out.
  const chosen = ticked.filter((c) => {
    const now = board.posts.find((p) => p.id === c.id) ?? c;
    return sendable(now.status, now.internalReview);
  });
  const toggle = (post: PostSummary) => setTicked(chosen.some((p) => p.id === post.id) ? chosen.filter((p) => p.id !== post.id) : [...chosen, post]);
  const problem = new Set(chosen.map((p) => p.clientId)).size > 1 ? "oneClient" : chosen.length > POSTS_PER_LINK ? "tooMany" : null;
  const View = view === "list" ? PostList : MonthView;
  const inOrder = (a: PostSummary, b: PostSummary) =>
    // Posts with no date come last.
    `${a.scheduledOn ?? "9"} ${a.scheduledTime ?? ""}`.localeCompare(`${b.scheduledOn ?? "9"} ${b.scheduledTime ?? ""}`);

  return (
    <div className="flex flex-col gap-4">
      {board.canEdit && board.posts.some((p) => sendable(p.status, p.internalReview)) && <p className="text-sm text-muted-foreground">{t("selectHint")}</p>}
      <View {...board} selection={board.canEdit ? { ids: new Set(chosen.map((p) => p.id)), toggle } : null} />
      {chosen.length > 0 && (
        <div className="sticky bottom-3 z-10 flex flex-wrap items-center gap-3 rounded-2xl border bg-popover px-4 py-3 text-sm shadow-lift" data-testid="send-bar">
          <p role="status" className="font-medium">
            {t("selected", { count: chosen.length })}
          </p>
          {problem && (
            <p role="alert" className="min-w-0 flex-1 basis-60 text-warning" data-testid="send-problem">
              {t(problem)}
            </p>
          )}
          <div className="ms-auto flex gap-2">
            <Button type="button" variant="outline" onClick={() => setTicked([])} data-testid="send-clear">
              {t("clearSelection")}
            </Button>
            <Button
              type="button"
              disabled={problem !== null}
              data-testid="send-open"
              onClick={() =>
                setRequest({ agencyId: board.agencyId, clientId: chosen[0].clientId, zone: board.zone, posts: [...chosen].sort(inOrder).map((p) => ({ id: p.id, base: p.editVersion, topic: p.topic })) })
              }
            >
              {t("send.action")}
            </Button>
          </div>
        </div>
      )}
      <SendDialog request={request} onClose={() => setRequest(null)} onSent={() => setTicked([])} />
    </div>
  );
}
