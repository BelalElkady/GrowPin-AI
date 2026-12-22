"use client";

import { useTranslations } from "next-intl";
import { type BoardProps, PostCard } from "@/components/posts/post-card";
import { useDayFormat } from "@/components/posts/use-day-format";
import { type Move, useMoves } from "@/components/posts/use-moves";
import { monthGrid } from "@/lib/posts/filters";
import type { PostSummary } from "@/lib/posts/queries";
import { cn } from "@/lib/utils";

const byTime = (a: PostSummary, b: PostSummary) => (a.scheduledTime ?? "").localeCompare(b.scheduledTime ?? "");
export const postsOn = (posts: PostSummary[], day: string | null) => posts.filter((p) => p.scheduledOn === day).sort(byTime);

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
