"use server";

import { redirect } from "next/navigation";
import type { Locale } from "@/i18n/routing";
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
  redirect(`/${locale}/app/${data}`);
}
