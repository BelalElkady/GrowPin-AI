"use server";

import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { SUPPORT_HOURS } from "./hours";

// Only an owner of the agency can do this; the database decides.
export async function grantSupportAccessAction(rawLocale: Locale, clientId: string, hours: number): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(clientId) || !(SUPPORT_HOURS as readonly number[]).includes(hours)) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("grant_support_access", { _client: clientId, _hours: hours });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}

export async function revokeSupportAccessAction(rawLocale: Locale, grantId: string): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(grantId)) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("revoke_support_access", { _grant: grantId });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}
