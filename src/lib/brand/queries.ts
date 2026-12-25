import { isUuid } from "@/lib/agency/queries";
import { loaded } from "@/lib/supabase/loaded";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type BrandKit = {
  displayName: string;
  primaryColor: string;
  accentColor: string;
  contactLine: string;
  footerText: string;
  logoLight: string | null;
  logoDark: string | null;
};

const COLUMNS = "display_name, primary_color, accent_color, contact_line, footer_text, logo_light, logo_dark";

type Row = {
  display_name: string;
  primary_color: string;
  accent_color: string;
  contact_line: string;
  footer_text: string;
  logo_light: string | null;
  logo_dark: string | null;
};

const toKit = (r: Row): BrandKit => ({
  displayName: r.display_name,
  primaryColor: r.primary_color,
  accentColor: r.accent_color,
  contactLine: r.contact_line,
  footerText: r.footer_text,
  logoLight: r.logo_light,
  logoDark: r.logo_dark,
});

// What the form starts from when no kit was saved.
export const defaultBrandKit = (name: string): BrandKit => ({
  displayName: name,
  primaryColor: "#1f2937",
  accentColor: "#f5ef42",
  contactLine: "",
  footerText: "",
  logoLight: null,
  logoDark: null,
});

// The agency's kit: the default of its projects. Throws when it cannot be read: saving a form that
// started empty would overwrite it.
export async function getBrandKit(agencyId: string): Promise<BrandKit | null> {
  if (!isUuid(agencyId)) return null;
  const supabase = await createSupabaseServerClient();
  const { data } = loaded(await supabase.from("brand_kits").select(COLUMNS).eq("agency_id", agencyId).maybeSingle());
  return data ? toKit(data) : null;
}

// The kit a project's clients see: its own, else its agency's, as private.project_brand picks it.
// `agencyHasKit`: there is one to go back to.
// Throws when it cannot be read: the agency's must not stand in for one that failed to load.
export async function getProjectBrandKit(agencyId: string, clientId: string): Promise<(BrandKit & { own: boolean; agencyHasKit: boolean }) | null> {
  if (!isUuid(agencyId) || !isUuid(clientId)) return null;
  const supabase = await createSupabaseServerClient();
  const [own, agency] = await Promise.all([
    supabase.from("client_brand_kits").select(COLUMNS).eq("client_id", clientId).maybeSingle(),
    supabase.from("brand_kits").select(COLUMNS).eq("agency_id", agencyId).maybeSingle(),
  ]);
  if (own.error) throw own.error;
  if (own.data) return { ...toKit(own.data), own: true, agencyHasKit: !!agency.data };
  if (agency.error) throw agency.error;
  return agency.data ? { ...toKit(agency.data), own: false, agencyHasKit: true } : null;
}
