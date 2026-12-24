"use server";

import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { odooOrigin } from "./address";
import { type Provider, PROVIDERS } from "./figures";

// Connecting a CRM or ERP. The website only stores the key (it goes straight to Vault) and asks for a
// read; the worker does the reading. A key is never sent back, not even in an error.

// As the database checks it: it goes into a request header.
const KEY = /^[!-~]{1,4096}$/;
// Odoo's own rule for the name of a database, which also goes into a header.
const DATABASE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,199}$/;
const NAME = /^[^\p{Cc}]{1,200}$/u;
const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** What Odoo needs besides the key. The date is the day the key ends, if it does. */
export type OdooDetails = { address: string; database: string; login: string; expiresOn: string };

function odooDetails(raw: Partial<OdooDetails> | undefined): { address: string; database: string; login: string; expiresOn: string | null } | null {
  const address = odooOrigin(text(raw?.address));
  const database = text(raw?.database);
  const login = text(raw?.login);
  const expiresOn = text(raw?.expiresOn);
  const day = expiresOn ? new Date(`${expiresOn}T00:00:00Z`) : null;
  const today = new Date().toISOString().slice(0, 10);
  if (!address || !DATABASE.test(database) || !NAME.test(login)) return null;
  if (day && (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== expiresOn || expiresOn <= today)) return null;
  return { address, database, login, expiresOn: expiresOn || null };
}

export async function connectSystemAction(
  rawLocale: Locale,
  input: { clientId: string; provider: Provider; key: string; odoo?: OdooDetails },
): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  const key = text(input.key);
  if (!isUuid(input.clientId) || !PROVIDERS.includes(input.provider) || !KEY.test(key)) return { ok: false, error: "invalid_input" };
  const odoo = input.provider === "odoo" ? odooDetails(input.odoo) : null;
  if (input.provider === "odoo" && !odoo) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const none = null as unknown as string; // The generated types do not know that a function takes null.
  const { error } = await supabase.rpc("connect_client_system", {
    _client: input.clientId,
    _provider: input.provider,
    _address: odoo?.address ?? none,
    _database: odoo?.database ?? none,
    _login: odoo?.login ?? none,
    _key: key,
    _expires_on: odoo?.expiresOn ?? none,
  });
  return done(locale, error);
}

export async function refreshSystemAction(rawLocale: Locale, id: string): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(id)) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  return done(locale, (await supabase.rpc("request_system_refresh", { _id: id })).error);
}

export async function disconnectSystemAction(rawLocale: Locale, id: string): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(id)) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  return done(locale, (await supabase.rpc("disconnect_client_system", { _id: id })).error);
}

function done(locale: Locale, error: unknown): ActionResult {
  if (error) return { ok: false, error: toErrorCode(error) };
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}
