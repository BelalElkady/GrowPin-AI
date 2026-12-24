import type { createSupabaseServerClient } from "@/lib/supabase/server";
import type { MetaEnv } from "./env";

export async function mayConnectMeta(...args: [Awaited<ReturnType<typeof createSupabaseServerClient>>, MetaEnv, string]): Promise<boolean> {
  void args;
  return true;
}
