"use server";

import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { updateClientAction } from "@/lib/clients/actions";
import type { ClientInput } from "@/lib/clients/schema";
import { type ActionResult, type ErrorCode, toErrorCode } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/database.types";
import type { FactChange } from "./drafts";
import { FIELDS, fieldByKey } from "./fields";
import { FACT_SOURCES } from "./sources";
import { validateFactValue } from "./values";

type Supabase = Awaited<ReturnType<typeof createSupabaseServerClient>>;

async function writeFact(supabase: Supabase, clientId: string, change: FactChange): Promise<ErrorCode | null> {
  const def = fieldByKey(change.field);
  if (!def || !FACT_SOURCES.includes(change.source)) return "invalid_input";
  let stored: unknown = null;
  if (change.source !== "missing") {
    const checked = validateFactValue(def, change.value);
    if (!checked.ok) return "invalid_input";
    stored = checked.value;
  }
  const { error } = await supabase.rpc("set_client_fact", {
    _client: clientId,
    _field: def.key,
    _value: stored as Json,
    _source: change.source,
    ...(change.sourceRef ? { _source_ref: change.sourceRef } : {}),
  });
  return error ? toErrorCode(error) : null;
}

// The client page's one save button: the details (when they changed) and every changed fact. Each
// input is written on its own, so one that is refused is reported and the others are still saved.
export async function saveClientInputsAction(
  rawLocale: Locale,
  clientId: string,
  input: { details: ClientInput | null; facts: FactChange[] },
): Promise<ActionResult<{ errors: Record<string, ErrorCode> }>> {
  const locale = resolveLocale(rawLocale);
  if (
    !isUuid(clientId) ||
    !Array.isArray(input?.facts) ||
    input.facts.length > FIELDS.length ||
    !input.facts.every((f) => typeof f?.field === "string" && fieldByKey(f.field))
  )
    return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const errors: Record<string, ErrorCode> = {};
  if (input.details) {
    const res = await updateClientAction(locale, clientId, input.details);
    if (!res.ok) errors.details = res.error;
  }
  for (const change of input.facts) {
    const error = await writeFact(supabase, clientId, change);
    if (error) errors[change.field] = error;
  }
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: { errors } };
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
