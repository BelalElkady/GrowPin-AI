"use server";

import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// Marks all of the signed-in user's unread notifications as read.
export async function markAllNotificationsReadAction(rawLocale: Locale): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("mark_notifications_read", { _ids: null as unknown as string[] });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}
