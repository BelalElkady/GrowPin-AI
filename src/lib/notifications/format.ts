// The unread count shown on the bell: nothing for none, "99+" beyond 99.
export function badgeText(unread: number): string {
  if (unread <= 0) return "";
  return unread > 99 ? "99+" : String(unread);
}

type Subject = {
  kind: string;
  runId: string | null;
  agencyId: string;
  clientId: string | null;
  clientName: string;
  unanswered: number;
  /** How far the files of a link are; null without a link. */
  previewStatus: string | null;
  /** Whether the reader is still one of the agency's reviewers. */
  reviews: boolean;
  /** The month of the earliest dated post it is about, as YYYY-MM. */
  month: string | null;
};

// Where a notification leads, in the bell and in its email: the run, the connected system on the project page, or the client's posts in their
// month. Without a name the reader has lost the client, so the page is not narrowed to it.
export function notificationHref(n: Pick<Subject, "runId" | "agencyId" | "clientId" | "clientName" | "month"> & { kind?: string }): string {
  if (n.runId) return `/app/${n.agencyId}/runs/${n.runId}`;
  if (n.kind?.startsWith("system_")) return `/app/${n.agencyId}/projects${n.clientId && n.clientName ? `/${n.clientId}?tab=profile#client-systems` : ""}`;
  const base = `/app/${n.agencyId}/content`;
  if (!n.clientId || !n.clientName) return base;
  return `${base}?client=${n.clientId}${n.month ? `&month=${n.month}` : ""}`;
}

// The messages of a warning about a link the client cannot answer, because its files are not ready.
export const UNREADY = { failed: "approval_expiring_failed", preparing: "approval_expiring_preparing" } as const;

export function unreadyKey(n: Pick<Subject, "kind" | "unanswered" | "previewStatus">): (typeof UNREADY)[keyof typeof UNREADY] | null {
  if (n.kind !== "approval_expiring" || n.unanswered === 0 || !n.previewStatus || n.previewStatus === "ready") return null;
  return n.previewStatus === "failed" ? UNREADY.failed : UNREADY.preparing;
}

// The message under notifications.kind. News about posts of a client the reader has lost names
// nobody, and someone who is no longer a manager is not asked for a review.
export function bellKey(n: Pick<Subject, "kind" | "runId" | "clientName" | "unanswered" | "previewStatus" | "reviews">): string {
  if (n.runId === null && !n.clientName) return "hidden";
  if (n.kind === "post_review_needed" && !n.reviews) return "not_reviewing";
  return unreadyKey(n) ?? n.kind;
}

type Item = { decision: string | null; decided_via: string | null; closed_at: string | null };
type LinkRow<I extends Item = Item> = {
  withdrawn_at: string | null;
  expired_at: string | null;
  expires_at: string;
  approval_items: I[];
};

const byClient = (i: Item) => i.decision !== null && i.decided_via === "link";

// The posts of a link that still wait for an answer: none once it ended.
function open<I extends Item>(link: LinkRow<I> | null, now: Date): I[] {
  if (!link || link.withdrawn_at || link.expired_at || new Date(link.expires_at) <= now) return [];
  return link.approval_items.filter((i) => !i.decision && !i.closed_at);
}

// How a link stands: the client's own answers, not what the team recorded, and the posts still
// waiting for one. In step with private.work_counts.
export function linkCounts(link: LinkRow | null, now: Date): { approved: number; changes: number; unanswered: number } {
  const answers = (link?.approval_items ?? []).filter(byClient);
  return {
    approved: answers.filter((i) => i.decision === "approved").length,
    changes: answers.filter((i) => i.decision === "changes").length,
    unanswered: open(link, now).length,
  };
}

// The month of the earliest dated post that news about a link is about. In step with
// private.work_month.
export function linkMonth(link: LinkRow<Item & { posts: { scheduled_on: string | null } | null }> | null, kind: string, now: Date): string | null {
  const about = kind === "approval_expiring" ? open(link, now) : (link?.approval_items ?? []).filter(byClient);
  const days = about.flatMap((i) => i.posts?.scheduled_on ?? []).sort();
  return days[0]?.slice(0, 7) ?? null;
}
