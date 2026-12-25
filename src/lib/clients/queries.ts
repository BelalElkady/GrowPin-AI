import { isUuid } from "@/lib/agency/queries";
import { gapCountsFor } from "@/lib/knowledge/queries";
import { loaded } from "@/lib/supabase/loaded";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type ClientMember = { userId: string; fullName: string };
export type ClientSummary = {
  id: string;
  name: string;
  website: string | null;
  members: ClientMember[];
  gapCount: number;
  /** False while the guided setup is unfinished. */
  setupDone: boolean;
};

async function membersFor(
  clientIds: string[],
): Promise<Map<string, ClientMember[]>> {
  const out = new Map<string, ClientMember[]>();
  if (clientIds.length === 0) return out;
  const supabase = await createSupabaseServerClient();
  const { data: links } = loaded(await supabase
    .from("client_members")
    .select("client_id, user_id")
    .in("client_id", clientIds));
  const userIds = [...new Set((links ?? []).map((l) => l.user_id))];
  const names = new Map<string, string>();
  if (userIds.length > 0) {
    const { data: profiles } = loaded(await supabase
      .from("profiles")
      .select("id, full_name")
      .in("id", userIds));
    for (const p of profiles ?? []) names.set(p.id, p.full_name ?? "");
  }
  for (const l of links ?? []) {
    const list = out.get(l.client_id) ?? [];
    list.push({ userId: l.user_id, fullName: names.get(l.user_id) ?? "" });
    out.set(l.client_id, list);
  }
  return out;
}

// RLS decides which clients the caller sees.
export async function listClients(agencyId: string): Promise<ClientSummary[]> {
  if (!isUuid(agencyId)) return [];
  const supabase = await createSupabaseServerClient();
  const { data } = loaded(await supabase
    .from("clients")
    .select("id, name, website, setup_completed_at")
    .eq("agency_id", agencyId)
    .order("created_at", { ascending: true }));
  const rows = data ?? [];
  const ids = rows.map((r) => r.id);
  const [members, gaps] = await Promise.all([membersFor(ids), gapCountsFor(ids)]);
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    website: r.website,
    members: members.get(r.id) ?? [],
    gapCount: gaps.get(r.id) ?? 0,
    setupDone: r.setup_completed_at !== null,
  }));
}

// Null for unknown, malformed or invisible ids.
export async function getClient(
  clientId: string,
): Promise<(Omit<ClientSummary, "gapCount"> & { agencyId: string; internalReview: boolean; setupStep: number; team: string[] | null }) | null> {
  if (!isUuid(clientId)) return null;
  const supabase = await createSupabaseServerClient();
  const { data } = loaded(await supabase
    .from("clients")
    .select("id, agency_id, name, website, internal_review, setup_completed_at, setup_step, team")
    .eq("id", clientId)
    .maybeSingle());
  if (!data) return null;
  const members = await membersFor([data.id]);
  return {
    id: data.id,
    agencyId: data.agency_id,
    name: data.name,
    website: data.website,
    internalReview: data.internal_review,
    setupDone: data.setup_completed_at !== null,
    setupStep: data.setup_step,
    team: data.team,
    members: members.get(data.id) ?? [],
  };
}
