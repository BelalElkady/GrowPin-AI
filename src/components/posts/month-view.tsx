"use client";

import { type BoardProps, PostCard } from "@/components/posts/post-card";
import { PostDays, postsOn, UndatedPosts } from "@/components/posts/post-list";
import { useDayFormat } from "@/components/posts/use-day-format";
import { useMoves } from "@/components/posts/use-moves";
import { monthGrid } from "@/lib/posts/filters";
import { cn } from "@/lib/utils";

// A calendar from a medium screen up, and the same posts as a list by day on a phone.
export function MonthView(board: BoardProps) {
  const { posts, move } = useMoves(board.posts);
  const dayFormat = useDayFormat();
  const days = monthGrid(board.month, 0);
  return (
    <div className="flex flex-col gap-6" data-testid="month-view">
      <div className="hidden overflow-hidden rounded-2xl border md:block">
        <div className="grid grid-cols-7 border-b bg-muted/50">
          {days.slice(0, 7).map((day) => (
            <p key={day} className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">
              {dayFormat(day, { weekday: "short" })}
            </p>
          ))}
        </div>
        {/* The lines between days are the gap showing the border colour behind. */}
        <ol className="grid grid-cols-7 gap-px bg-border">
          {days.map((day) => (
            <li
              key={day}
              data-testid={`day-${day}`}
              onDragOver={board.canEdit ? (e) => e.preventDefault() : undefined}
              onDrop={
                board.canEdit
                  ? (e) => {
                      e.preventDefault();
                      move(e.dataTransfer.getData("text/plain"), day);
                    }
                  : undefined
              }
              className={cn("flex min-h-28 min-w-0 flex-col gap-1 bg-background p-1", !day.startsWith(board.month) && "bg-muted/40")}
            >
              <time
                dateTime={day}
                className={cn(
                  "self-start rounded-full px-1.5 text-xs tabular-nums",
                  day === board.today ? "bg-primary font-bold text-primary-foreground" : "text-muted-foreground",
                )}
              >
                {dayFormat(day, { day: "numeric" })}
              </time>
              {postsOn(posts, day).map((p) => (
                <PostCard key={p.id} post={p} move={move} board={board} />
              ))}
            </li>
          ))}
        </ol>
      </div>
      <div className="md:hidden">
        <PostDays posts={posts} move={move} board={board} />
      </div>
      <UndatedPosts posts={posts} move={move} board={board} />
    </div>
  );
}
