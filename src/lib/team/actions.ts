"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { sendInvitationEmail } from "@/lib/email/send-invitation";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
const INVITE_ROLES = ["admin", "strategist", "viewer"] as const;
const ALL_ROLES = ["owner", ...INVITE_ROLES] as const;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const teamPath = (locale: Locale, agencyId: string) =>
  `/${locale}/app/${agencyId}/team`;

export async function inviteMemberAction(
  rawLocale: Locale,
  agencyId: string,
  input: { email: string; role: string },
): Promise<ActionResult<{ link: string; emailSent: boolean }>> {
  const locale = resolveLocale(rawLocale);
  const email = String(input?.email ?? "").trim().toLowerCase();
  const role = String(input?.role ?? "");
  if (!isUuid(agencyId) || email.length > 254 || !EMAIL.test(email))
    return { ok: false, error: "invalid_input" };
  if (!(INVITE_ROLES as readonly string[]).includes(role))
    return { ok: false, error: "invalid_input" };

  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };

  const { data, error } = await supabase.rpc("invite_member", {
    _agency: agencyId,
    _email: email,
    _role: role,
  });
  const row = Array.isArray(data) ? data[0] : data;
  if (error || !row?.token) return { ok: false, error: toErrorCode(error) };

  const link = `${SITE_URL}/${locale}/invite/${row.token}`;

  const [{ data: agency }, { data: profile }] = await Promise.all([
    supabase.from("agencies").select("name").eq("id", agencyId).maybeSingle(),
    supabase
      .from("profiles")
      .select("full_name")
      .eq("id", auth.user.id)
      .maybeSingle(),
  ]);
  const { sent } = await sendInvitationEmail({
    to: email,
    agencyName: agency?.name ?? "GrowPin",
    inviterName: profile?.full_name || auth.user.email || "",
    role: role as (typeof INVITE_ROLES)[number],
    link,
    locale,
  });

  revalidatePath(teamPath(locale, agencyId));
  return { ok: true, data: { link, emailSent: sent } };
}

export async function revokeInvitationAction(
  rawLocale: Locale,
  agencyId: string,
  invitationId: string,
): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(agencyId) || !isUuid(invitationId))
    return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("revoke_invitation", {
    _invitation: invitationId,
  });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(teamPath(locale, agencyId));
  return { ok: true, data: undefined };
}

export async function changeRoleAction(
  rawLocale: Locale,
  agencyId: string,
  userId: string,
  role: string,
): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (
    !isUuid(agencyId) ||
    !isUuid(userId) ||
    !(ALL_ROLES as readonly string[]).includes(role)
  )
    return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("change_member_role", {
    _agency: agencyId,
    _user: userId,
    _role: role,
  });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(teamPath(locale, agencyId));
  return { ok: true, data: undefined };
}

export async function removeMemberAction(
  rawLocale: Locale,
  agencyId: string,
  userId: string,
): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(agencyId) || !isUuid(userId))
    return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("remove_member", {
    _agency: agencyId,
    _user: userId,
  });
  if (error) return { ok: false, error: toErrorCode(error) };
  if (auth.user.id === userId) redirect(`/${locale}/app`);
  revalidatePath(teamPath(locale, agencyId));
  return { ok: true, data: undefined };
}

export async function acceptInvitationAction(
  rawLocale: Locale,
  token: string,
): Promise<ActionResult<{ agencyId: string }>> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(token)) return { ok: false, error: "invitation_invalid" };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("accept_invitation", {
    _token: token,
  });
  if (error || !data) return { ok: false, error: toErrorCode(error) };
  redirect(`/${locale}/app/${data}`);
}
