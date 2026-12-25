import { cache } from "react";
import { z } from "zod";
import { isUuid } from "@/lib/agency/queries";
import { sharedChecks, type AccountCheck } from "@/lib/reports/account-check";
import { loaded } from "@/lib/supabase/loaded";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { TOKEN_PATTERN } from "./status";

export type ShareLinkRow = {
  id: string;
  token: string;
  version: number;
  includeAppendices: boolean;
  qaOverride: boolean;
  expiresAt: string | null;
  revokedAt: string | null;
  lastOpenedAt: string | null;
  openCount: number;
  createdAt: string;
};

// Visible only to people who may edit the client (the token is a secret).
export async function listShareLinks(runId: string): Promise<ShareLinkRow[]> {
  if (!isUuid(runId)) return [];
  const supabase = await createSupabaseServerClient();
  const { data } = loaded(await supabase
    .from("share_links")
    .select("id, token, version, include_appendices, qa_override, expires_at, revoked_at, last_opened_at, open_count, created_at")
    .eq("run_id", runId)
    .order("created_at", { ascending: false }));
  return (data ?? []).map((l) => ({
    id: l.id,
    token: l.token,
    version: l.version,
    includeAppendices: l.include_appendices,
    qaOverride: l.qa_override,
    expiresAt: l.expires_at,
    revokedAt: l.revoked_at,
    lastOpenedAt: l.last_opened_at,
    openCount: l.open_count,
    createdAt: l.created_at,
  }));
}

const sharedReport = z.object({
  brand: z.object({
    display_name: z.string(),
    primary_color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    accent_color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    contact_line: z.string(),
    footer_text: z.string(),
    logo_light: z.string().nullable(),
  }),
  client_name: z.string().nullable(),
  type: z.object({ en: z.string(), ar: z.string() }),
  language: z.string(),
  date: z.string(),
  narrative: z.string().nullable(),
  data: z.unknown(),
  appendices: z.array(z.object({ agent: z.string(), narrative: z.string() })),
  // Absent when the database is from before a report could have several.
  account_checks: z.unknown().optional(),
});

export type SharedReport = Omit<z.infer<typeof sharedReport>, "account_checks"> & { account_checks: AccountCheck[] };

// The public read: works without a session. Unknown, revoked and expired links all give null.
// Cached per request: the page and its metadata both ask, and every successful read counts as an
// open, so a single visit must be one read.
export const getSharedReport = cache(async function getSharedReport(token: string): Promise<SharedReport | null> {
  if (!TOKEN_PATTERN.test(token)) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_shared_report", { _token: token });
  if (error || !data) return null;
  const parsed = sharedReport.safeParse(data);
  if (!parsed.success) return null;
  // The database sends a check only when it was checked and the agency chose to show it.
  return { ...parsed.data, account_checks: sharedChecks(parsed.data.account_checks) };
});
