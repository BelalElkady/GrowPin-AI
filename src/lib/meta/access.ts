import type { createSupabaseServerClient } from "@/lib/supabase/server";
import { metaAccess, type MetaEnv } from "./env";

/**
 * Whether this client's agency may sign in with Facebook now. The agency is read from the client itself:
 * the one in an address, or in the sign-in's state, is only what the browser says.
 */
export async function mayConnectMeta(supabase: Awaited<ReturnType<typeof createSupabaseServerClient>>, env: MetaEnv, clientId: string): Promise<boolean> {
  if (env.testAgencies === null) return true;
  const { data } = await supabase.from("clients").select("agency_id").eq("id", clientId).maybeSingle();
  return !!data && metaAccess(env, data.agency_id) === "open";
}
