"use server";

import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { parseAgencyInput } from "@/lib/agency/validate";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { parseFullName, parsePreferences, type Theme } from "./validate";

async function currentUserId() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  return { supabase, userId: data.user?.id ?? null };
}

export async function updatePreferencesAction(input: {
  locale?: Locale;
  theme?: Theme;
}): Promise<ActionResult> {
  const prefs = parsePreferences(input);
  if (!prefs) return { ok: false, error: "invalid_input" };
  const { supabase, userId } = await currentUserId();
  if (!userId) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase
    .from("user_preferences")
    .update(prefs)
    .eq("user_id", userId);
  if (error) return { ok: false, error: toErrorCode(error) };
  return { ok: true, data: undefined };
}

export async function updateProfileAction(input: {
  fullName: string;
}): Promise<ActionResult> {
  const fullName = parseFullName(input);
  if (!fullName) return { ok: false, error: "invalid_input" };
  const { supabase, userId } = await currentUserId();
  if (!userId) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase
    .from("profiles")
    .update({ full_name: fullName })
    .eq("id", userId);
  if (error) return { ok: false, error: toErrorCode(error) };
  return { ok: true, data: undefined };
}

export async function updateAgencyAction(
  rawLocale: Locale,
  agencyId: string,
  input: { name: string; country?: string },
): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  const parsed = parseAgencyInput(input);
  if (!parsed || !isUuid(String(agencyId)))
    return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("update_agency", {
    _agency: agencyId,
    _name: parsed.name,
    // The generated type omits nullability; null clears the country.
    _country: (parsed.country ?? null) as unknown as string,
  });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app/${agencyId}`, "layout");
  return { ok: true, data: undefined };
}
