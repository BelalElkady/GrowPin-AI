import { isUuid } from "@/lib/agency/queries";
import { loaded } from "@/lib/supabase/loaded";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { type Provider, readFigures, type SystemFigures } from "./figures";

export type ClientSystem = {
  id: string;
  provider: Provider;
  status: "checking" | "connected" | "attention";
  /** Why the last read failed, as in client_systems.error_code. */
  error: string | null;
  keyExpiresOn: string | null;
  figures: SystemFigures | null;
  readAt: string | null;
};

// The CRMs and ERPs connected to a client. The key, the address and the sign-in name never come here: the
// table grants browsers only these columns.
export async function listClientSystems(clientId: string): Promise<ClientSystem[]> {
  if (!isUuid(clientId)) return [];
  const supabase = await createSupabaseServerClient();
  const { data } = loaded(await supabase
    .from("client_systems")
    .select("id, provider, status, error_code, key_expires_on, figures, figures_at")
    .eq("client_id", clientId)
    .order("provider"));
  return (data ?? []).map((s) => ({
    id: s.id,
    provider: s.provider as Provider,
    status: s.status as ClientSystem["status"],
    error: s.error_code,
    keyExpiresOn: s.key_expires_on,
    figures: readFigures(s.figures),
    readAt: s.figures_at,
  }));
}
