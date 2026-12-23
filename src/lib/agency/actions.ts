"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { parseAgencyInput } from "@/lib/agency/validate";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function createAgencyAction(
  rawLocale: Locale,
  formData: { name: string; country?: string },
): Promise<ActionResult<{ agencyId: string }>> {
  const locale = resolveLocale(rawLocale);
  const parsed = parseAgencyInput(formData);
  if (!parsed) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_agency", {
    _name: parsed.name,
    _country: parsed.country,
  });
  if (error || !data) return { ok: false, error: toErrorCode(error) };
  // Straight into the first project's setup.
  redirect(`/${locale}/app/${data}/projects/new`);
}

// Owners and admins only, and the zone must be one the database knows: both are checked there.
export async function setAgencyTimeZoneAction(rawLocale: Locale, agencyId: string, zone: string): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(String(agencyId)) || typeof zone !== "string" || !zone) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("set_agency_time_zone", { _agency: agencyId, _zone: zone });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app/${agencyId}`, "layout");
  return { ok: true, data: undefined };
}
