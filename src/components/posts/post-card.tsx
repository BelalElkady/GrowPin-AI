"use client";

import { ArrowRightLeftIcon, EllipsisIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { PostStatusBadge } from "@/components/posts/post-status";
import type { Move } from "@/components/posts/use-moves";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link } from "@/i18n/navigation";
import { textDirection } from "@/lib/i18n/direction";
import { sendable } from "@/lib/posts/content";
import { dayIn, daysBetween } from "@/lib/posts/filters";
import type { PostSummary } from "@/lib/posts/queries";
import { cn } from "@/lib/utils";

// What the month and the list share. `zone` and `today` are the agency's.
export type BoardProps = {
  agencyId: string;
  posts: PostSummary[];
  month: string;
  zone: string;
  today: string;
  canEdit: boolean;
  showClient: boolean;
};

// The posts ticked to be sent to a client. Null for people who cannot send.
export type Selection = { ids: ReadonlySet<string>; toggle: (post: PostSummary) => void } | null;
export type ViewProps = BoardProps & { selection: Selection };

export function PostCard({ post, move, board }: { post: PostSummary; move: Move; board: ViewProps }) {
  const t = useTranslations("content");
  const ta = useTranslations("approvals");
  const tch = useTranslations("runs.calendar.channel");
  const movable = board.canEdit && post.status !== "posted";
  const selection = sendable(post.status, post.internalReview) ? board.selection : null;
  const topic = post.topic || t("untitled");
  const waiting = post.waitingSince ? daysBetween(dayIn(board.zone, new Date(post.waitingSince)), board.today) : null;
  return (
    <article
      data-testid="post-card"
      data-post={post.id}
      draggable={movable}
      onDragStart={(e) => e.dataTransfer.setData("text/plain", post.id)}
      className={cn("flex min-w-0 flex-col items-start gap-1 rounded-lg border bg-card p-2 text-xs shadow-card", movable && "cursor-grab")}
    >
      <div className="flex w-full items-start gap-1.5">
        {selection && (
          <Checkbox checked={selection.ids.has(post.id)} onCheckedChange={() => selection.toggle(post)} aria-label={ta("select", { topic })} data-testid="post-select" />
        )}
        <p className="min-w-0 flex-1 text-muted-foreground">
          {tch(post.channel)}
          {post.scheduledTime && (
            <>
              {" · "}
              <bdi dir="ltr">{post.scheduledTime}</bdi>
            </>
          )}
        </p>
        {movable && <MoveMenu post={post} topic={topic} move={move} />}
      </div>
      <Link
        href={`/app/${board.agencyId}/content/${post.id}`}
        draggable={false}
        dir={textDirection(topic)}
        className="align-page line-clamp-2 w-full break-words text-sm font-semibold underline-offset-4 hover:underline"
      >
        {topic}
      </Link>
      {board.showClient && <bdi className="w-full truncate text-muted-foreground">{post.clientName}</bdi>}
      <PostStatusBadge status={post.status} waitingDays={waiting} />
    </article>
  );
}

// The keyboard way to do what dragging does.
function MoveMenu({ post, topic, move }: { post: PostSummary; topic: string; move: Move }) {
  const t = useTranslations("content");
  const tc = useTranslations("common");
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="icon-xs" aria-label={t("menu", { topic })} data-testid="post-menu" data-post-menu={post.id}>
            <EllipsisIcon aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto">
          <DropdownMenuItem
            data-testid="post-move"
            onSelect={() => {
              setDate(post.scheduledOn ?? "");
              setOpen(true);
            }}
          >
            <ArrowRightLeftIcon aria-hidden />
            {t("move")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("move")}</DialogTitle>
            <DialogDescription>
              <bdi>{topic}</bdi>
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              setOpen(false);
              move(post.id, date, true);
            }}
          >
            <div className="flex flex-col gap-2">
              <Label htmlFor="moveDate">{t("date")}</Label>
              <Input id="moveDate" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
            </div>
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline">
                  {tc("cancel")}
                </Button>
              </DialogClose>
              <Button type="submit" disabled={!date} data-testid="move-submit">
                {t("moveSubmit")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
