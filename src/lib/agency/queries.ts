import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { AgencyRole } from "./permissions";

const ROLES: readonly string[] = ["owner", "admin", "strategist", "viewer"];
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (v: string): boolean => UUID.test(v);

type Embedded = { id: string; name: string; country: string | null };
const one = <T>(v: T | T[] | null): T | null =>
  Array.isArray(v) ? (v[0] ?? null) : v;

export async function getMyAgencies(): Promise<
  { id: string; name: string; role: AgencyRole }[]
> {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return [];
  const { data } = await supabase
    .from("agency_members")
    .select("role, joined_at, agencies(id, name, country)")
    .eq("user_id", auth.user.id)
    .order("joined_at", { ascending: true });
  const out: { id: string; name: string; role: AgencyRole }[] = [];
  for (const row of data ?? []) {
    const a = one(row.agencies as Embedded | Embedded[] | null);
    if (a && ROLES.includes(row.role))
      out.push({ id: a.id, name: a.name, role: row.role as AgencyRole });
  }
  return out;
}

// Returns null (never throws) for non-members, unknown ids and malformed ids.
export async function getMembership(agencyId: string): Promise<{
  agency: { id: string; name: string; country: string | null };
  role: AgencyRole;
} | null> {
  if (!isUuid(agencyId)) return null;
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const { data } = await supabase
    .from("agency_members")
    .select("role, agencies(id, name, country)")
    .eq("agency_id", agencyId)
    .eq("user_id", auth.user.id)
    .maybeSingle();
  if (!data || !ROLES.includes(data.role)) return null;
  const a = one(data.agencies as Embedded | Embedded[] | null);
  if (!a) return null;
  return {
    agency: { id: a.id, name: a.name, country: a.country },
    role: data.role as AgencyRole,
  };
}

export async function getAgencyCounts(
  agencyId: string,
): Promise<{ clients: number; members: number }> {
  const supabase = await createSupabaseServerClient();
  const [c, m] = await Promise.all([
    supabase
      .from("clients")
      .select("id", { count: "exact", head: true })
      .eq("agency_id", agencyId),
    supabase
      .from("agency_members")
      .select("user_id", { count: "exact", head: true })
      .eq("agency_id", agencyId),
  ]);
  return { clients: c.count ?? 0, members: m.count ?? 0 };
}

export async function getLastAgencyId(): Promise<string | null> {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const { data } = await supabase
    .from("user_preferences")
    .select("last_agency_id")
    .eq("user_id", auth.user.id)
    .maybeSingle();
  return data?.last_agency_id ?? null;
}
