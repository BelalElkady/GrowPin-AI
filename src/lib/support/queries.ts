import { isUuid } from "@/lib/agency/queries";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type SupportGrantRow = {
  id: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  views: number;
  lastViewedAt: string | null;
};

// An owner's (or admin's) view of who could look at a client and what they opened. The database
// shows grants and the audit log only to the agency's owners and admins.
export async function listSupportGrants(clientId: string): Promise<SupportGrantRow[]> {
  if (!isUuid(clientId)) return [];
  const supabase = await createSupabaseServerClient();
  const [grants, views] = await Promise.all([
    supabase.from("support_grants").select("id, created_at, expires_at, revoked_at").eq("client_id", clientId).order("created_at", { ascending: false }).limit(20),
    supabase.from("audit_events").select("created_at, metadata").eq("action", "support.viewed").eq("target_id", clientId).order("created_at", { ascending: false }).limit(1000),
  ]);
  const byGrant = new Map<string, { n: number; last: string }>();
  for (const v of views.data ?? []) {
    const id = (v.metadata as { grant?: string } | null)?.grant;
    if (!id) continue;
    const cur = byGrant.get(id);
    byGrant.set(id, { n: (cur?.n ?? 0) + 1, last: cur?.last ?? v.created_at });
  }
  return (grants.data ?? []).map((g) => ({
    id: g.id,
    createdAt: g.created_at,
    expiresAt: g.expires_at,
    revokedAt: g.revoked_at,
    views: byGrant.get(g.id)?.n ?? 0,
    lastViewedAt: byGrant.get(g.id)?.last ?? null,
  }));
}

export type OpenSupportGrant = { grantId: string; agencyId: string; agencyName: string; clientId: string; clientName: string; expiresAt: string };

// Platform admins: what is open to support right now (names and times only).
export async function listOpenSupportGrants(): Promise<OpenSupportGrant[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.rpc("admin_list_support_grants");
  return (data ?? []).map((g) => ({
    grantId: g.grant_id,
    agencyId: g.agency_id,
    agencyName: g.agency_name,
    clientId: g.client_id,
    clientName: g.client_name,
    expiresAt: g.expires_at,
  }));
}
