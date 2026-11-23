"use server";

import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createShareSchema, endOfDayUtc } from "./validate";

// Creates a link under the user's session; the database checks the right to share, the QA rule
// (a report that did not pass needs the override, a blocked one is refused) and the brand kit.
export async function createShareLinkAction(rawLocale: Locale, runId: string, input: unknown): Promise<ActionResult<{ token: string }>> {
  const locale = resolveLocale(rawLocale);
  const parsed = createShareSchema.safeParse(input);
  if (!isUuid(runId) || !parsed.success) return { ok: false, error: "invalid_input" };
  const expires = parsed.data.expiresOn ? endOfDayUtc(parsed.data.expiresOn) : null;
  if (parsed.data.expiresOn && !expires) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { data: token, error } = await supabase.rpc("create_share_link", {
    _run: runId,
    _version: parsed.data.version,
    _appendices: parsed.data.appendices,
    _expires: expires as string,
    _override: parsed.data.override,
  });
  if (error || !token) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: { token } };
}

export async function revokeShareLinkAction(rawLocale: Locale, linkId: string): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(linkId)) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("revoke_share_link", { _id: linkId });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}
