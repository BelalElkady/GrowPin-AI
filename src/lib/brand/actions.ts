"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, type ErrorCode, toErrorCode } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { type BrandKit, getBrandKit, getProjectBrandKit } from "./queries";
import { brandKitSchema, CONTENT_TYPE, detectLogo, isLogoPath, MAX_LOGO_BYTES } from "./validate";

const BUCKET = "brand-logos";
type StoredLogo = { ok: true; path: string | null } | { ok: false; error: ErrorCode };
type Supabase = Awaited<ReturnType<typeof createSupabaseServerClient>>;

// A new logo, checked by its bytes and stored in the folder of the agency or project it belongs to.
async function storeLogo(supabase: Supabase, folder: string, bytes: Uint8Array): Promise<StoredLogo> {
  const ext = detectLogo(bytes);
  if (!ext) return { ok: false, error: "unsupported_type" as const };
  const path = `${folder}/${randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: CONTENT_TYPE[ext] });
  if (error) return { ok: false, error: "not_allowed" as const };
  return { ok: true, path };
}

// null: no new file.
async function uploadLogo(supabase: Supabase, folder: string, file: FormDataEntryValue | null): Promise<StoredLogo> {
  if (!(file instanceof File) || file.size === 0) return { ok: true, path: null };
  if (file.size > MAX_LOGO_BYTES) return { ok: false, error: "file_too_large" as const };
  return storeLogo(supabase, folder, new Uint8Array(await file.arrayBuffer()));
}

// A project's own copy of the logo it starts with: the agency's file goes when the agency replaces it.
async function copyLogo(supabase: Supabase, folder: string, path: string): Promise<StoredLogo> {
  const { data } = await supabase.storage.from(BUCKET).download(path);
  if (!data) return { ok: false, error: "unknown" as const };
  return storeLogo(supabase, folder, new Uint8Array(await data.arrayBuffer()));
}

// Saves a kit from its form. Fields: displayName, primaryColor, accentColor, contactLine, footerText;
// logoLight / logoDark (new files); removeLogoLight / removeLogoDark. `folder` is the id of the agency
// or project the kit belongs to, and `current` the kit the form started from.
async function saveKit(
  locale: Locale,
  supabase: Supabase,
  folder: string,
  current: BrandKit | null,
  form: FormData,
  write: (kit: BrandKit) => PromiseLike<{ error: { message: string } | null }>,
): Promise<ActionResult> {
  const parsed = brandKitSchema.safeParse({
    displayName: form.get("displayName"),
    primaryColor: form.get("primaryColor"),
    accentColor: form.get("accentColor"),
    contactLine: form.get("contactLine") ?? "",
    footerText: form.get("footerText") ?? "",
  });
  if (!parsed.success) return { ok: false, error: "invalid_input" };

  const added: string[] = [];
  const drop = async (paths: string[]) => {
    if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
  };
  const logos: (string | null)[] = [];
  for (const [name, existing] of [["Light", current?.logoLight], ["Dark", current?.logoDark]] as const) {
    let logo = await uploadLogo(supabase, folder, form.get(`logo${name}`));
    let path = logo.ok ? logo.path : null;
    if (logo.ok && !path && form.get(`removeLogo${name}`) !== "1" && isLogoPath(existing)) {
      if (existing.startsWith(`${folder}/`)) {
        logos.push(existing);
        continue;
      }
      logo = await copyLogo(supabase, folder, existing);
      path = logo.ok ? logo.path : null;
    }
    if (!logo.ok) {
      await drop(added);
      return { ok: false, error: logo.error };
    }
    if (path) added.push(path);
    logos.push(path);
  }
  const [logoLight, logoDark] = logos as [string | null, string | null];

  const { error } = await write({ ...parsed.data, logoLight, logoDark });
  if (error) {
    await drop(added);
    return { ok: false, error: toErrorCode(error) };
  }
  // Logos of this kit that are no longer used go, and never another's. A failure here only leaves an
  // unused file behind.
  await drop([current?.logoLight, current?.logoDark].filter((p): p is string => !!p && p.startsWith(`${folder}/`) && !logos.includes(p)));
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}

const rpcFields = (kit: BrandKit) => ({
  _display_name: kit.displayName,
  _primary: kit.primaryColor,
  _accent: kit.accentColor,
  _contact: kit.contactLine,
  _footer: kit.footerText,
  _logo_light: kit.logoLight as string,
  _logo_dark: kit.logoDark as string,
});

// The agency's kit, for owners and admins.
export async function saveBrandKitAction(rawLocale: Locale, agencyId: string, form: FormData): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(agencyId)) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  let current: BrandKit | null;
  try {
    current = await getBrandKit(agencyId);
  } catch {
    return { ok: false, error: "unknown" };
  }
  return saveKit(locale, supabase, agencyId, current, form, (kit) => supabase.rpc("save_brand_kit", { _agency: agencyId, ...rpcFields(kit) }));
}

// A project's own kit, for whoever may edit the project. The first one starts from the agency's.
export async function saveProjectBrandKitAction(rawLocale: Locale, clientId: string, form: FormData): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(clientId)) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { data: client } = await supabase.from("clients").select("agency_id").eq("id", clientId).maybeSingle();
  if (!client) return { ok: false, error: "not_allowed" };
  let current: BrandKit | null;
  try {
    current = await getProjectBrandKit(client.agency_id, clientId);
  } catch {
    return { ok: false, error: "unknown" };
  }
  return saveKit(locale, supabase, clientId, current, form, (kit) => supabase.rpc("save_project_brand_kit", { _client: clientId, ...rpcFields(kit) }));
}

// Deletes a project's own kit, so that it uses its agency's again.
export async function resetProjectBrandKitAction(rawLocale: Locale, clientId: string): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(clientId)) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { data: own } = await supabase.from("client_brand_kits").select("logo_light, logo_dark").eq("client_id", clientId).maybeSingle();
  const { error } = await supabase.rpc("reset_project_brand_kit", { _client: clientId });
  if (error) return { ok: false, error: toErrorCode(error) };
  // The project's own copies. A failure here only leaves an unused file behind.
  const logos = [own?.logo_light, own?.logo_dark].filter((p) => isLogoPath(p));
  if (logos.length) await supabase.storage.from(BUCKET).remove(logos);
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}
