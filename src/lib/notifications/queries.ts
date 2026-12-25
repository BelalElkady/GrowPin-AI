import { getMyAgencies } from "@/lib/agency/queries";
import { isManager } from "@/lib/agency/permissions";
import { linkCounts, linkMonth } from "@/lib/notifications/format";
import { loaded } from "@/lib/supabase/loaded";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type NotificationItem = {
  id: string;
  kind: string;
  runId: string | null;
  agencyId: string;
  clientId: string | null;
  clientName: string;
  typeKey: string;
  contactName: string;
  approved: number;
  changes: number;
  unanswered: number;
  waiting: number;
  previewStatus: string | null;
  /** Whether the reader is still an owner or admin there. */
  reviews: boolean;
  month: string | null;
  createdAt: string;
  read: boolean;
};

// The signed-in user's unread count and their 10 latest notifications (RLS limits both to their own).
// Names and counts are read now, with the user's own access: someone who lost the client gets none.
export async function listMyNotifications(): Promise<{ unread: number; items: NotificationItem[] }> {
  const supabase = await createSupabaseServerClient();
  const [unread, latest, agencies] = await Promise.all([
    supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
    supabase
      .from("notifications")
      .select(
        `id, kind, run_id, agency_id, client_id, link_id, created_at, read_at, clients(name, waiting:posts(count), dated:posts(scheduled_on)), runs(type_key),
        approval_links(contact_name, withdrawn_at, expired_at, expires_at, preview_status,
          approval_items(decision, decided_via, closed_at, posts(scheduled_on)))`,
      )
      .eq("clients.waiting.status", "internal_review")
      // Only the earliest dated one.
      .eq("clients.dated.status", "internal_review")
      .not("clients.dated.scheduled_on", "is", null)
      .order("scheduled_on", { referencedTable: "clients.dated" })
      .limit(1, { referencedTable: "clients.dated" })
      .order("created_at", { ascending: false })
      .limit(10),
    getMyAgencies(),
  ]);
  const { count } = loaded(unread);
  const { data } = loaded(latest);
  const now = new Date();
  const managed = new Set(agencies.filter((a) => isManager(a.role)).map((a) => a.id));
  return {
    unread: count ?? 0,
    items: (data ?? []).map((n) => ({
      id: n.id,
      kind: n.kind,
      runId: n.run_id,
      agencyId: n.agency_id,
      clientId: n.client_id,
      clientName: n.clients?.name ?? "",
      typeKey: n.runs?.type_key ?? "",
      contactName: n.approval_links?.contact_name ?? "",
      ...linkCounts(n.approval_links, now),
      waiting: n.clients?.waiting[0]?.count ?? 0,
      previewStatus: n.approval_links?.preview_status ?? null,
      reviews: managed.has(n.agency_id),
      month: n.link_id ? linkMonth(n.approval_links, n.kind, now) : (n.clients?.dated[0]?.scheduled_on?.slice(0, 7) ?? null),
      createdAt: n.created_at,
      read: n.read_at !== null,
    })),
  };
}
