"use client";

import { ArrowRightLeftIcon, EllipsisIcon } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useOptimistic, useState, useTransition } from "react";
import { toast } from "sonner";
import { PostStatusBadge } from "@/components/posts/post-status";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { textDirection } from "@/lib/i18n/direction";
import { schedulePostAction } from "@/lib/posts/actions";
import { dayIn, daysBetween, monthGrid } from "@/lib/posts/filters";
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

const byTime = (a: PostSummary, b: PostSummary) => (a.scheduledTime ?? "").localeCompare(b.scheduledTime ?? "");
export const postsOn = (posts: PostSummary[], day: string | null) => posts.filter((p) => p.scheduledOn === day).sort(byTime);

export const useDayFormat = () => {
  const format = useFormatter();
  return (day: string, options: { weekday?: "short" | "long"; day?: "numeric"; month?: "short" | "long" }) =>
    format.dateTime(new Date(`${day}T00:00:00Z`), { ...options, timeZone: "UTC" });
};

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
  const move = (id: string, on: string) => {
    const post = shown.find((p) => p.id === id);
    if (!post || post.status === "posted" || post.scheduledOn === on) return;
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

export function PostCard({ post, move, board }: { post: PostSummary; move: Move; board: BoardProps }) {
  const t = useTranslations("content");
  const tch = useTranslations("runs.calendar.channel");
  const movable = board.canEdit && post.status !== "posted";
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
      <div className="flex w-full items-start gap-1">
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
        className="line-clamp-2 w-full break-words text-sm font-semibold underline-offset-4 hover:underline"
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
          <Button type="button" variant="ghost" size="icon-xs" aria-label={t("menu", { topic })} data-testid="post-menu">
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
              move(post.id, date);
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

// The month as a list of the days that have posts.
export function PostDays({ posts, move, board }: { posts: PostSummary[]; move: Move; board: BoardProps }) {
  const t = useTranslations("content");
  const dayFormat = useDayFormat();
  const days = monthGrid(board.month, 0).filter((d) => d.startsWith(board.month) && posts.some((p) => p.scheduledOn === d));
  if (days.length === 0) return <p className="text-sm text-muted-foreground">{t("emptyMonth")}</p>;
  return (
    <ol className="flex flex-col gap-4">
      {days.map((day) => (
        <li key={day} className="flex flex-col gap-2" data-testid={`agenda-${day}`}>
          <h3 className={cn("text-sm font-semibold", day === board.today && "text-chart-1")}>
            {dayFormat(day, { weekday: "long", day: "numeric", month: "long" })}
          </h3>
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {postsOn(posts, day).map((p) => (
              <li key={p.id} className="flex min-w-0 flex-col">
                <PostCard post={p} move={move} board={board} />
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

export function UndatedPosts({ posts, move, board }: { posts: PostSummary[]; move: Move; board: BoardProps }) {
  const t = useTranslations("content");
  const undated = postsOn(posts, null);
  if (undated.length === 0) return null;
  return (
    <section className="flex flex-col gap-2" data-testid="undated-posts">
      <h3 className="text-sm font-semibold">{t("noDate")}</h3>
      <ul className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {undated.map((p) => (
          <li key={p.id} className="flex min-w-0 flex-col">
            <PostCard post={p} move={move} board={board} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PostList(board: BoardProps) {
  const { posts, move } = useMoves(board.posts);
  return (
    <div className="flex flex-col gap-6" data-testid="post-list">
      <PostDays posts={posts} move={move} board={board} />
      <UndatedPosts posts={posts} move={move} board={board} />
    </div>
  );
}
