import { getTranslations, setRequestLocale } from "next-intl/server";
import { InviteDialog } from "@/components/team/invite-dialog";
import { MemberList } from "@/components/team/member-list";
import { PendingInvitations } from "@/components/team/pending-invitations";
import { invitableRoles, isManager } from "@/lib/agency/permissions";
import { getMembership } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";

export default async function TeamPage({
  params,
}: {
  params: Promise<{ locale: string; agencyId: string }>;
}) {
  const { locale: rawLocale, agencyId } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  const { user, supabase } = await requireUser(
    locale,
    `/app/${agencyId}/team`,
  );
  // The layout renders the no-access panel, but pages must not rely on it.
  const membership = await getMembership(agencyId);
  if (!membership) return null;
  const myRole = membership.role;
  const manager = isManager(myRole);

  const [t, team, invites] = await Promise.all([
    getTranslations("team"),
    supabase.rpc("agency_team", { _agency: agencyId }),
    manager
      ? supabase
          .from("invitations")
          .select("id, email, role, token, expires_at")
          .eq("agency_id", agencyId)
          .is("accepted_at", null)
          .is("revoked_at", null)
          .gt("expires_at", new Date().toISOString())
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] }),
  ]);

  const members = (team.data ?? []).map((m) => ({
    userId: m.user_id,
    email: m.email,
    fullName: m.full_name,
    role: m.role as "owner" | "admin" | "strategist" | "viewer",
    joinedAt: m.joined_at,
  }));
  const invitations = (invites.data ?? []).map((i) => ({
    id: i.id,
    email: i.email,
    role: i.role as "admin" | "strategist" | "viewer",
    token: i.token,
    expiresAt: i.expires_at,
  }));
  const roles = invitableRoles(myRole);

  return (
    <div className="flex flex-col gap-8 px-6 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-extrabold ltr:tracking-tight sm:text-3xl">{t("title")}</h1>
          <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
        </div>
        {roles.length > 0 && <InviteDialog agencyId={agencyId} roles={roles} />}
      </div>
      <MemberList
        agencyId={agencyId}
        members={members}
        myUserId={user.id}
        myRole={myRole}
      />
      {manager && (
        <PendingInvitations agencyId={agencyId} invitations={invitations} />
      )}
    </div>
  );
}
