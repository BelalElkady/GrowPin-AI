"use server";

import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { type ContactInput, contactSchema } from "./schema";

// Creates a contact (contactId null) or edits one. The database checks the right to edit the client.
export async function saveContactAction(rawLocale: Locale, clientId: string, contactId: string | null, input: ContactInput): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  const parsed = contactSchema.safeParse(input);
  if (!isUuid(clientId) || (contactId !== null && !isUuid(contactId)) || !parsed.success) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("save_client_contact", {
    _client: clientId,
    // The generated types omit nullability; a null id creates, a null email or phone is left empty.
    _id: contactId as string,
    _name: parsed.data.name,
    _role: parsed.data.role,
    _language: parsed.data.language,
    _email: parsed.data.email as string,
    _phone: parsed.data.phone as string,
  });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}

export async function deleteContactAction(rawLocale: Locale, contactId: string): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(contactId)) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("delete_client_contact", { _id: contactId });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}

export async function setInternalReviewAction(rawLocale: Locale, clientId: string, on: boolean): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(clientId) || typeof on !== "boolean") return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("set_client_internal_review", { _client: clientId, _on: on });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}
