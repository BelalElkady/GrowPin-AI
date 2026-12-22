import { useTranslations } from "next-intl";
import { Badge } from "@/components/ui/badge";
import type { PostStatus } from "@/lib/posts/content";

const TONE = {
  draft: "muted",
  internal_review: "warning",
  ready: "active",
  with_client: "warning",
  changes_requested: "destructive",
  approved: "success",
  posted: "secondary",
} as const satisfies Record<PostStatus, string>;

// `waitingDays` is how long the client has had the post.
export function PostStatusBadge({ status, waitingDays }: { status: PostStatus; waitingDays?: number | null }) {
  const t = useTranslations("content");
  return (
    <Badge variant={TONE[status]} className="max-w-full" data-testid="post-status" data-status={status}>
      <span className="truncate">
        {t(`status.${status}`)}
        {!!waitingDays && ` (${t("waiting", { days: waitingDays })})`}
      </span>
    </Badge>
  );
}
