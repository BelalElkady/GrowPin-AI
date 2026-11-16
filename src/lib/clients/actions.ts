"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { type ClientInput, clientInputSchema, websiteOrNull } from "./schema";

export async function createClientAction(
  rawLocale: Locale,
  agencyId: string,
  input: ClientInput,
): Promise<ActionResult<{ clientId: string }>> {
  const locale = resolveLocale(rawLocale);
  const parsed = clientInputSchema.safeParse(input);
  if (!isUuid(agencyId) || !parsed.success)
    return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { data, error } = await supabase.rpc("create_client", {
    _agency: agencyId,
    _name: parsed.data.name,
    ...(websiteOrNull(parsed.data.website)
      ? { _website: parsed.data.website }
      : {}),
  });
  if (error || !data) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app/${agencyId}`, "layout");
  redirect(`/${locale}/app/${agencyId}/clients/${data}`);
}

export async function updateClientAction(
  rawLocale: Locale,
  clientId: string,
  input: ClientInput,
): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  const parsed = clientInputSchema.safeParse(input);
  if (!isUuid(clientId) || !parsed.success)
    return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { data, error } = await supabase
    .from("clients")
    .update({
      name: parsed.data.name,
      website: websiteOrNull(parsed.data.website),
    })
    .eq("id", clientId)
    .select("id, agency_id");
  if (error) return { ok: false, error: toErrorCode(error) };
  // RLS filters rows silently: no row back means the update was not allowed.
  if (!data || data.length === 0) return { ok: false, error: "not_allowed" };
  revalidatePath(`/${locale}/app/${data[0].agency_id}`, "layout");
  return { ok: true, data: undefined };
}

export async function setClientMembersAction(
  rawLocale: Locale,
  clientId: string,
  userIds: string[],
): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (
    !isUuid(clientId) ||
    !Array.isArray(userIds) ||
    !userIds.every((u) => typeof u === "string" && isUuid(u))
  )
    return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("set_client_members", {
    _client: clientId,
    _user_ids: [...new Set(userIds)],
  });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}
