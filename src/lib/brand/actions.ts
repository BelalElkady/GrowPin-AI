"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getBrandKit } from "./queries";
import { brandKitSchema, CONTENT_TYPE, detectLogo, isLogoPath, MAX_LOGO_BYTES } from "./validate";

const BUCKET = "brand-logos";
type Supabase = Awaited<ReturnType<typeof createSupabaseServerClient>>;

// A new logo file, checked by its bytes and stored under the agency's folder. null: no new file.
async function uploadLogo(supabase: Supabase, agencyId: string, file: FormDataEntryValue | null) {
  if (!(file instanceof File) || file.size === 0) return { ok: true as const, path: null };
  if (file.size > MAX_LOGO_BYTES) return { ok: false as const, error: "file_too_large" as const };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = detectLogo(bytes);
  if (!ext) return { ok: false as const, error: "unsupported_type" as const };
  const path = `${agencyId}/${randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: CONTENT_TYPE[ext] });
  if (error) return { ok: false as const, error: "not_allowed" as const };
  return { ok: true as const, path };
}

// Saves the brand kit from the settings form. Fields: displayName, primaryColor, accentColor,
// contactLine, footerText; logoLight / logoDark (new files); removeLogoLight / removeLogoDark.
export async function saveBrandKitAction(rawLocale: Locale, agencyId: string, form: FormData): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  const parsed = brandKitSchema.safeParse({
    displayName: form.get("displayName"),
    primaryColor: form.get("primaryColor"),
    accentColor: form.get("accentColor"),
    contactLine: form.get("contactLine") ?? "",
    footerText: form.get("footerText") ?? "",
  });
  if (!isUuid(agencyId) || !parsed.success) return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };

  const current = await getBrandKit(agencyId);
  const [light, dark] = [await uploadLogo(supabase, agencyId, form.get("logoLight")), await uploadLogo(supabase, agencyId, form.get("logoDark"))];
  const fail = [light, dark].find((r) => !r.ok);
  if (fail && !fail.ok) {
    await supabase.storage.from(BUCKET).remove([light, dark].flatMap((r) => (r.ok && r.path ? [r.path] : [])));
    return { ok: false, error: fail.error };
  }
  const pick = (uploaded: string | null, remove: boolean, existing: string | null | undefined) =>
    uploaded ?? (remove ? null : isLogoPath(existing) ? existing : null);
  const logoLight = pick(light.ok ? light.path : null, form.get("removeLogoLight") === "1", current?.logoLight);
  const logoDark = pick(dark.ok ? dark.path : null, form.get("removeLogoDark") === "1", current?.logoDark);

  const { error } = await supabase.rpc("save_brand_kit", {
    _agency: agencyId,
    _display_name: parsed.data.displayName,
    _primary: parsed.data.primaryColor,
    _accent: parsed.data.accentColor,
    _contact: parsed.data.contactLine,
    _footer: parsed.data.footerText,
    _logo_light: logoLight as string,
    _logo_dark: logoDark as string,
  });
  if (error) {
    await supabase.storage.from(BUCKET).remove([light, dark].flatMap((r) => (r.ok && r.path ? [r.path] : [])));
    return { ok: false, error: toErrorCode(error) };
  }
  // Logos that are no longer used go; a failure here only leaves an unused file behind.
  const unused = [current?.logoLight, current?.logoDark].filter((p): p is string => !!p && p !== logoLight && p !== logoDark);
  if (unused.length) await supabase.storage.from(BUCKET).remove(unused);
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}
