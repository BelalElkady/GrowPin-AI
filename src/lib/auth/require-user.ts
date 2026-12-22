import { headers } from "next/headers";
import { redirect } from "next/navigation";
import type { Locale } from "@/i18n/routing";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { ADDRESS_HEADER, returnPath } from "./return-path";

// `path` (required) is the caller's own current path without the locale
// prefix, e.g. "/app/123". It is passed explicitly so the sign-in page can send the user back after authenticating, with the
// query and the rest of the address when the proxy passed them on.
export async function requireUser(locale: Locale, path: string) {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    const next = encodeURIComponent(returnPath((await headers()).get(ADDRESS_HEADER), locale, path));
    redirect(`/${locale}/sign-in?next=${next}`);
  }
  return { user: data.user, supabase };
}
