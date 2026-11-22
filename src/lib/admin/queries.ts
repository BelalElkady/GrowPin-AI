import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Tables } from "@/lib/supabase/database.types";

export type AgentRow = Tables<"agents">;
export type PromptVersionRow = Tables<"prompt_versions">;

export async function isPlatformAdmin(): Promise<boolean> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("is_platform_admin");
  return !error && data === true;
}

export async function listAgents(): Promise<AgentRow[]> {
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase.from("agents").select("*").order("sort_order");
  return data ?? [];
}

export async function getAgentDetail(
  key: string,
): Promise<{ agent: AgentRow; versions: PromptVersionRow[] } | null> {
  if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) return null;
  const supabase = await createSupabaseServerClient();
  const [agent, versions] = await Promise.all([
    supabase.from("agents").select("*").eq("key", key).maybeSingle(),
    supabase
      .from("prompt_versions")
      .select("*")
      .eq("agent_key", key)
      .order("version", { ascending: false }),
  ]);
  if (!agent.data) return null;
  return { agent: agent.data, versions: versions.data ?? [] };
}
