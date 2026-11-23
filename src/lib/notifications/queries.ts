import { createSupabaseServerClient } from "@/lib/supabase/server";

export type NotificationItem = {
  id: string;
  kind: string;
  runId: string;
  agencyId: string;
  clientName: string;
  typeKey: string;
  createdAt: string;
  read: boolean;
};

// The signed-in user's unread count and their 10 latest notifications (RLS limits both to their own).
export async function listMyNotifications(): Promise<{ unread: number; items: NotificationItem[] }> {
  const supabase = await createSupabaseServerClient();
  const [{ count }, { data }] = await Promise.all([
    supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
    supabase
      .from("notifications")
      .select("id, kind, run_id, agency_id, created_at, read_at, clients(name), runs(type_key)")
      .order("created_at", { ascending: false })
      .limit(10),
  ]);
  return {
    unread: count ?? 0,
    items: (data ?? []).map((n) => ({
      id: n.id,
      kind: n.kind,
      runId: n.run_id,
      agencyId: n.agency_id,
      clientName: n.clients?.name ?? "",
      typeKey: n.runs?.type_key ?? "",
      createdAt: n.created_at,
      read: n.read_at !== null,
    })),
  };
}
