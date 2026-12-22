import { linkCounts } from "@/lib/notifications/format";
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
  createdAt: string;
  read: boolean;
};

// The signed-in user's unread count and their 10 latest notifications (RLS limits both to their own).
// Names and counts are read now, with the user's own access: someone who lost the client gets none.
export async function listMyNotifications(): Promise<{ unread: number; items: NotificationItem[] }> {
  const supabase = await createSupabaseServerClient();
  const [{ count }, { data }] = await Promise.all([
    supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
    supabase
      .from("notifications")
      .select(
        `id, kind, run_id, agency_id, client_id, created_at, read_at, clients(name, waiting:posts(count)), runs(type_key),
        approval_links(contact_name, withdrawn_at, expired_at, expires_at, approval_items(decision, decided_via, closed_at))`,
      )
      .eq("clients.waiting.status", "internal_review")
      .order("created_at", { ascending: false })
      .limit(10),
  ]);
  const now = new Date();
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
      createdAt: n.created_at,
      read: n.read_at !== null,
    })),
  };
}
