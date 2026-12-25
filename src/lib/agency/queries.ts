import { cache } from "react";
import { loaded } from "@/lib/supabase/loaded";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { AgencyRole } from "./permissions";

const ROLES: readonly string[] = ["owner", "admin", "strategist", "viewer"];
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (v: string): boolean => UUID.test(v);

type Embedded = { id: string; name: string; country: string | null; time_zone?: string | null };
const one = <T>(v: T | T[] | null): T | null =>
  Array.isArray(v) ? (v[0] ?? null) : v;

export async function getMyAgencies(): Promise<
  { id: string; name: string; role: AgencyRole }[]
> {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return [];
  const { data } = loaded(await supabase
    .from("agency_members")
    .select("role, joined_at, agencies(id, name, country)")
    .eq("user_id", auth.user.id)
    .order("joined_at", { ascending: true }));
  const out: { id: string; name: string; role: AgencyRole }[] = [];
  for (const row of data ?? []) {
    const a = one(row.agencies as Embedded | Embedded[] | null);
    if (a && ROLES.includes(row.role))
      out.push({ id: a.id, name: a.name, role: row.role as AgencyRole });
  }
  return out;
}

export type SupportContext = { grantId: string; clientId: string; clientName: string; expiresAt: string };
export type Membership = {
  agency: { id: string; name: string; country: string | null; timeZone: string | null };
  role: AgencyRole;
  /** Set when the person is not a member but holds an owner-given support grant (read-only). */
  support: SupportContext | null;
};

// Returns null for non-members without a grant, unknown ids and malformed ids. Throws when it cannot be
// read: a member must not be told they have no access.
// Cached per request, so a support person's page view is recorded once however many components ask.
export const getMembership = cache(async function getMembership(agencyId: string): Promise<Membership | null> {
  if (!isUuid(agencyId)) return null;
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const { data } = loaded(await supabase
    .from("agency_members")
    .select("role, agencies(id, name, country, time_zone)")
    .eq("agency_id", agencyId)
    .eq("user_id", auth.user.id)
    .maybeSingle());
  if (data && ROLES.includes(data.role)) {
    const a = one(data.agencies as Embedded | Embedded[] | null);
    if (!a) return null;
    return { agency: { id: a.id, name: a.name, country: a.country, timeZone: a.time_zone ?? null }, role: data.role as AgencyRole, support: null };
  }
  // Not a member: an owner may have given support access to one client for a limited time. It reads
  // like a viewer, and each page opened this way is written to the agency's audit log.
  const { data: grant } = loaded(await supabase.rpc("support_agency_access", { _agency: agencyId }));
  const g = grant?.[0];
  if (!g) return null;
  await supabase.rpc("record_support_view", { _agency: agencyId });
  return {
    // Support access is not told the time zone, so it sees times as UTC.
    agency: { id: agencyId, name: g.agency_name, country: g.agency_country, timeZone: null },
    role: "viewer",
    support: { grantId: g.grant_id, clientId: g.client_id, clientName: g.client_name, expiresAt: g.expires_at },
  };
});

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
  [c, m].forEach(loaded);
  return { clients: c.count ?? 0, members: m.count ?? 0 };
}

export async function getLastAgencyId(): Promise<string | null> {
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const { data } = loaded(await supabase
    .from("user_preferences")
    .select("last_agency_id")
    .eq("user_id", auth.user.id)
    .maybeSingle());
  return data?.last_agency_id ?? null;
}
