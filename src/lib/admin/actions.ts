"use server";

import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { buildSystemPrompt, type OutputLanguage } from "@/lib/ai/contract";
import type { AiErrorCode } from "@/lib/ai/errors";
import { callModel, type ModelUsage } from "@/lib/ai/openrouter";
import { sampleArticleOptions, sampleInput } from "@/lib/ai/sample-input";
import { postFields } from "@/lib/reports/calendar-options";
import { calendarOutputFor, jsonSchemaFor } from "@/lib/ai/schemas";
import { parseStructured } from "@/lib/ai/structured";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { agentSettingsSchema, grantSchema, planPricesSchema, planSchema, planStorageSchema, promptSchema } from "./validate";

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

export type TestOutcome = {
  outcome: "ok" | AiErrorCode;
  text: string | null;
  parsed: unknown | null;
  issues: string[];
  usage: ModelUsage | null;
  latencyMs: number;
  model: string;
};

// Runs one agent version against the fictional sample client. Platform admins only; touches no
// client data. The call is always recorded, whatever the outcome.
export async function testAgentAction(
  rawLocale: Locale,
  key: string,
  version: number,
  language: OutputLanguage,
): Promise<ActionResult<TestOutcome>> {
  resolveLocale(rawLocale);
  if (
    typeof key !== "string" ||
    !KEY.test(key) ||
    !Number.isInteger(version) ||
    version < 1 ||
    (language !== "en" && language !== "ar")
  )
    return { ok: false, error: "invalid_input" };
  const supabase = await session();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  const admin = await supabase.rpc("is_platform_admin");
  if (admin.error || admin.data !== true) return { ok: false, error: "not_allowed" };

  const agent = await supabase.from("agents").select("*").eq("key", key).maybeSingle();
  if (!agent.data) return { ok: false, error: "not_found" };
  const pv = await supabase
    .from("prompt_versions")
    .select("body")
    .eq("agent_key", key)
    .eq("version", version)
    .maybeSingle();
  if (!pv.data) return { ok: false, error: "not_found" };

  const kind = agent.data.kind;
  // The article writer answers with an article's parts, not a post's.
  const fields = key === "article_writer" ? postFields(sampleArticleOptions(language)) : undefined;
  const result = await callModel({
    model: agent.data.model,
    system: buildSystemPrompt({ body: pv.data.body, kind, language, calendarFields: fields, channel: fields ? "blog" : null }),
    user: sampleInput(kind, language, key),
    maxTokens: agent.data.max_tokens,
    temperature: Number(agent.data.temperature),
    jsonSchema: jsonSchemaFor(kind, fields),
  });

  let outcome: TestOutcome["outcome"];
  let text: string | null = null;
  let parsed: unknown = null;
  let issues: string[] = [];
  if (result.ok) {
    text = result.text;
    const p = parseStructured(kind, result.text, fields && calendarOutputFor(fields));
    if (p.ok) {
      outcome = "ok";
      parsed = p.data;
    } else {
      outcome = "invalid_output";
      issues = p.issues;
    }
  } else {
    outcome = result.error;
  }
  const usage = result.usage;

  const rec = await supabase.rpc("admin_record_test_call", {
    _agent: key,
    _version: version,
    _model: agent.data.model,
    _tokens_in: usage?.tokensIn ?? 0,
    _tokens_out: usage?.tokensOut ?? 0,
    _cost: usage?.costUsd ?? (null as unknown as number),
    _latency: result.latencyMs,
    _outcome: outcome,
  });
  // Never log the text or the prompt: only the agent key and outcome.
  if (rec.error) console.error("admin test call not recorded", { agent: key, outcome });

  return {
    ok: true,
    data: { outcome, text, parsed, issues, usage, latencyMs: result.latencyMs, model: agent.data.model },
  };
}

export async function updateDeliverableTypeAction(
  rawLocale: Locale,
  key: string,
  coreAgents: unknown,
  optionalAgents: unknown,
  active: unknown,
): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (
    typeof key !== "string" ||
    !KEY.test(key) ||
    ![coreAgents, optionalAgents].every((l) => Array.isArray(l) && l.length <= 20 && l.every((a) => typeof a === "string" && KEY.test(a))) ||
    typeof active !== "boolean"
  )
    return { ok: false, error: "invalid_input" };
  const supabase = await session();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("admin_update_deliverable_type", {
    _key: key,
    _core_agents: coreAgents as string[],
    _optional_agents: optionalAgents as string[],
    _active: active,
  });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/admin/deliverables`);
  return { ok: true, data: undefined };
}

export async function savePlanAction(rawLocale: Locale, input: unknown): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  const parsed = planSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const supabase = await session();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  const p = parsed.data;
  const { error } = await supabase.rpc("admin_save_plan", {
    _key: p.key,
    _name_en: p.nameEn,
    _name_ar: p.nameAr,
    _runs: p.runs,
    _clients: p.clients,
    _seats: p.seats,
    _concurrent: p.concurrent,
    _active: p.active,
  });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/admin/plans`);
  return { ok: true, data: undefined };
}

export async function grantPlanAction(rawLocale: Locale, input: unknown): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  const parsed = grantSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const supabase = await session();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  const g = parsed.data;
  const { error } = await supabase.rpc("admin_grant_plan", {
    _agency: g.agencyId,
    _plan: g.planKey,
    _reason: g.reason,
    _ends_at: g.endsAt as string,
  });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/admin/agencies`);
  return { ok: true, data: undefined };
}

export async function revokeGrantAction(rawLocale: Locale, grantId: string): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (typeof grantId !== "string" || !/^[0-9a-f-]{36}$/.test(grantId)) return { ok: false, error: "invalid_input" };
  const supabase = await session();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("admin_revoke_grant", { _grant: grantId });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/admin/agencies`);
  return { ok: true, data: undefined };
}

export async function savePlanPricesAction(rawLocale: Locale, input: unknown): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  const parsed = planPricesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const supabase = await session();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("admin_set_plan_prices", {
    _key: parsed.data.key,
    _usd: parsed.data.usd as number,
    _egp: parsed.data.egp as number,
  });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/admin/plans`);
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}

export async function savePlanStorageAction(rawLocale: Locale, input: unknown): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  const parsed = planStorageSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid_input" };
  const supabase = await session();
  if (!supabase) return { ok: false, error: "not_authenticated" };
  const { error } = await supabase.rpc("admin_set_plan_storage", { _key: parsed.data.key, _gb: parsed.data.gb });
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/admin/plans`);
  return { ok: true, data: undefined };
}
