// The unread count shown on the bell: nothing for none, "99+" beyond 99.
export function badgeText(unread: number): string {
  if (unread <= 0) return "";
  return unread > 99 ? "99+" : String(unread);
}

type Subject = { kind: string; runId: string | null; agencyId: string; clientId: string | null; clientName: string };

// Where a notification leads, in the bell and in its email: the run, or the client's posts. Without
// a name the reader has lost the client, so the page is not narrowed to it.
export function notificationHref(n: Omit<Subject, "kind">): string {
  if (n.runId) return `/app/${n.agencyId}/runs/${n.runId}`;
  return `/app/${n.agencyId}/content${n.clientId && n.clientName ? `?client=${n.clientId}` : ""}`;
}

// The message under notifications.kind. News about posts of a client the reader has lost names nobody.
export function bellKey(n: Pick<Subject, "kind" | "runId" | "clientName">): string {
  return n.runId === null && !n.clientName ? "hidden" : n.kind;
}

type LinkRow = {
  withdrawn_at: string | null;
  expired_at: string | null;
  expires_at: string;
  approval_items: { decision: string | null; decided_via: string | null; closed_at: string | null }[];
};

// How a link stands: the client's own answers, not what the team recorded, and the posts still
// waiting for one, which are none once the link ended. In step with private.work_counts.
export function linkCounts(link: LinkRow | null, now: Date): { approved: number; changes: number; unanswered: number } {
  const items = link?.approval_items ?? [];
  const answered = (decision: string) => items.filter((i) => i.decision === decision && i.decided_via === "link").length;
  const live = link !== null && !link.withdrawn_at && !link.expired_at && new Date(link.expires_at) > now;
  return {
    approved: answered("approved"),
    changes: answered("changes"),
    unanswered: live ? items.filter((i) => !i.decision && !i.closed_at).length : 0,
  };
}
