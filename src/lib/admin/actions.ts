"use server";

import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { agentSettingsSchema, promptSchema } from "./validate";

const KEY = /^[a-z][a-z0-9_]{0,39}$/;

async function session() {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.auth.getUser();
  return data.user ? supabase : null;
}

function refresh(locale: Locale, key: string) {
  revalidatePath(`/${locale}/admin`);
  revalidatePath(`/${locale}/admin/agents/${key}`);
}

export async function updateAgentAction(
  rawLocale: Locale,
  key: string,
  input: unknown,
): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  const parsed = agentSettingsSchema.safeParse(input);
  if (typeof key !== "string" || !KEY.test(key) || !parsed.success)
    return { ok: false, error: "invalid_input" };
  const supabase = await session();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("admin_update_agent", {
    _key: key,
    _model: parsed.data.model,
    _max_tokens: parsed.data.maxTokens,
    _temperature: parsed.data.temperature,
    _active: parsed.data.active,
  });
  if (error) return { ok: false, error: toErrorCode(error) };
  refresh(locale, key);
  return { ok: true, data: undefined };
}

export async function savePromptAction(
  rawLocale: Locale,
  key: string,
  input: unknown,
): Promise<ActionResult<{ version: number }>> {
  const locale = resolveLocale(rawLocale);
  const parsed = promptSchema.safeParse(input);
  if (typeof key !== "string" || !KEY.test(key) || !parsed.success)
    return { ok: false, error: "invalid_input" };
  const supabase = await session();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  const { data, error } = await supabase.rpc("admin_save_prompt", {
    _key: key,
    _body: parsed.data.body,
    _note: parsed.data.note ?? "",
    _activate: parsed.data.activate,
  });
  if (error) return { ok: false, error: toErrorCode(error) };
  refresh(locale, key);
  return { ok: true, data: { version: data as number } };
}

export async function activatePromptAction(
  rawLocale: Locale,
  key: string,
  version: number,
): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (typeof key !== "string" || !KEY.test(key) || !Number.isInteger(version) || version < 1)
    return { ok: false, error: "invalid_input" };
  const supabase = await session();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("admin_activate_prompt", { _key: key, _version: version });
  if (error) return { ok: false, error: toErrorCode(error) };
  refresh(locale, key);
  return { ok: true, data: undefined };
}
