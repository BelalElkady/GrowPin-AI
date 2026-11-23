import { isUuid } from "@/lib/agency/queries";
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

export async function getBrandKit(agencyId: string): Promise<BrandKit | null> {
  if (!isUuid(agencyId)) return null;
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("brand_kits")
    .select("display_name, primary_color, accent_color, contact_line, footer_text, logo_light, logo_dark")
    .eq("agency_id", agencyId)
    .maybeSingle();
  if (!data) return null;
  return {
    displayName: data.display_name,
    primaryColor: data.primary_color,
    accentColor: data.accent_color,
    contactLine: data.contact_line,
    footerText: data.footer_text,
    logoLight: data.logo_light,
    logoDark: data.logo_dark,
  };
}
