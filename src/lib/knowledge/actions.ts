"use server";

import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/database.types";
import { fieldByKey } from "./fields";
import { FACT_SOURCES, type FactSource } from "./sources";
import { validateFactValue } from "./values";

export async function setFactAction(
  rawLocale: Locale,
  clientId: string,
  field: string,
  value: unknown,
  source: FactSource,
  sourceRef: Record<string, string> | null,
): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  const def = typeof field === "string" ? fieldByKey(field) : undefined;
  if (!isUuid(clientId) || !def || !FACT_SOURCES.includes(source))
    return { ok: false, error: "invalid_input" };
  let stored: unknown = null;
  if (source !== "missing") {
    const checked = validateFactValue(def, value);
    if (!checked.ok) return { ok: false, error: "invalid_input" };
    stored = checked.value;
  }
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("set_client_fact", {
    _client: clientId,
    _field: def.key,
    _value: stored as Json,
    _source: source,
    ...(sourceRef ? { _source_ref: sourceRef } : {}),
  });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}

export async function clearFactAction(
  rawLocale: Locale,
  clientId: string,
  field: string,
): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(clientId) || typeof field !== "string" || !fieldByKey(field))
    return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("clear_client_fact", {
    _client: clientId,
    _field: field,
  });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}
