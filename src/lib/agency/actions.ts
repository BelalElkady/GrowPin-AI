"use server";

import { redirect } from "next/navigation";
import type { Locale } from "@/i18n/routing";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function createAgencyAction(
  rawLocale: Locale,
  formData: { name: string; country?: string },
): Promise<ActionResult<{ agencyId: string }>> {
  const locale = resolveLocale(rawLocale);
  const name = String(formData?.name ?? "").trim();
  const country = String(formData?.country ?? "").trim().toUpperCase();
  if (name.length < 2 || name.length > 120)
    return { ok: false, error: "invalid_input" };
  if (country && !/^[A-Z]{2}$/.test(country))
    return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("create_agency", {
    _name: name,
    _country: country || undefined,
  });
  if (error || !data) return { ok: false, error: toErrorCode(error) };
  redirect(`/${locale}/app/${data}`);
}
