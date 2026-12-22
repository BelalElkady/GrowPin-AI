import { cache } from "react";
import type { z } from "zod";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { isHttpUrl } from "@/lib/clients/schema";
import { publicEnv } from "@/lib/env";
import { toErrorCode } from "@/lib/errors";
import { TOKEN_PATTERN } from "@/lib/share/status";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { approvalMessage, approvalUrl, whatsappUrl } from "./message";
import { approvalPageSchema, type Decision } from "./validate";

const hhmm = (time: string | null) => time?.slice(0, 5) ?? null;

// The client's page -----------------------------------------------------------

export type ApprovalFile = {
  id: string;
  kind: "image" | "video" | "pdf" | "link";
  name: string;
  // Null when it cannot be opened: a missing copy, or a link that is not http or https.
  url: string | null;
};

export type ApprovalPost = {
  id: string;
  channel: string;
  content: Record<string, string>;
  // The agency's wall clock, as stored: YYYY-MM-DD and HH:MM.
  scheduledOn: string | null;
  scheduledTime: string | null;
  files: ApprovalFile[];
  decision: Decision | null;
  note: string | null;
};

export type ApprovalPage = {
  brand: { displayName: string; primaryColor: string; contactLine: string; footerText: string; logoLight: string | null };
  clientName: string;
  contactName: string;
  language: Locale;
  timeZone: string;
  preparing: boolean;
  // The visitor is signed in and can see this client in the app, so their answer is refused.
  team: boolean;
  posts: ApprovalPost[];
};

type StoredFile = z.infer<typeof approvalPageSchema>["items"][number]["files"][number];

function pageFile(f: StoredFile): ApprovalFile {
  const base = { id: f.id, name: f.name };
  if (f.kind === "link") return { ...base, kind: "link", url: isHttpUrl(f.url) && URL.canParse(f.url) ? f.url : null };
  return {
    ...base,
    kind: f.mime?.startsWith("image/") ? "image" : f.mime?.startsWith("video/") ? "video" : "pdf",
    // Stored as path and query, so the address of Storage goes in front.
    url: f.url?.startsWith("/") ? publicEnv().supabaseUrl + f.url : null,
  };
}

// Works without a session. Null for an unknown, withdrawn or expired link. A failed read throws, so
// a short outage never tells the client that the link has ended; what is logged and thrown never
// holds the token. Cached per request: the page and its metadata both ask.
export const getApprovalPage = cache(async function getApprovalPage(token: string): Promise<ApprovalPage | null> {
  if (!TOKEN_PATTERN.test(token)) return null;
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("get_approval_page", { _token: token });
  if (error) {
    console.error("approval page not read", { code: error.code });
    throw new Error("approval page not read");
  }
  if (!data) return null;
  const parsed = approvalPageSchema.safeParse(data);
  if (!parsed.success) {
    console.error("approval page has an unexpected shape", { at: parsed.error.issues.map((i) => i.path.join(".")) });
    throw new Error("approval page has an unexpected shape");
  }
  const p = parsed.data;
  return {
    brand: {
      displayName: p.brand.display_name,
      primaryColor: p.brand.primary_color,
      contactLine: p.brand.contact_line,
      footerText: p.brand.footer_text,
      logoLight: p.brand.logo_light,
    },
    clientName: p.client_name,
    contactName: p.contact_name,
    language: p.language,
    timeZone: p.time_zone,
    preparing: p.preparing,
    team: p.team,
    posts: p.items.map((i) => ({
      id: i.id,
      channel: i.channel,
      content: i.content,
      scheduledOn: i.scheduled_on,
      scheduledTime: hhmm(i.scheduled_time),
      files: i.files.map(pageFile),
      decision: i.decision,
      note: i.note,
    })),
  };
});

// The team's side ---------------------------------------------------------------

export type ApprovalLink = {
  id: string;
  contactName: string;
  state: "live" | "withdrawn" | "expired";
  preview: "preparing" | "ready" | "failed";
  expiresAt: string;
  answered: number;
  total: number;
  // The address is a secret: only for people who may edit the client, and only while it opens.
  access: { url: string; whatsapp: string } | null;
};

const ended = (l: { withdrawn_at: string | null; expired_at: string | null; expires_at: string }): "withdrawn" | "expired" | null =>
  l.withdrawn_at ? "withdrawn" : l.expired_at || Date.parse(l.expires_at) <= Date.now() ? "expired" : null;

// Null for unknown, malformed or invisible ids. `withAccess` asks for the address too; someone who
// may not have it gets the rest.
export async function getApprovalLink(id: string, withAccess: boolean): Promise<ApprovalLink | null> {
  if (!isUuid(id)) return null;
  const supabase = await createSupabaseServerClient();
  const [link, items] = await Promise.all([
    // Named one by one: the table does not give out its secret, so reading it whole is refused.
    supabase
      .from("approval_links")
      .select("id, agency_id, contact_id, contact_name, language, expires_at, withdrawn_at, expired_at, preview_status")
      .eq("id", id)
      .maybeSingle(),
    supabase.from("approval_items").select("decision").eq("link_id", id),
  ]);
  if (link.error) throw link.error;
  if (items.error) throw items.error;
  const l = link.data;
  if (!l) return null;
  const state = ended(l) ?? "live";
  const total = items.data.length;

  let access: ApprovalLink["access"] = null;
  if (withAccess && state === "live") {
    const [token, details, kit] = await Promise.all([
      supabase.rpc("approval_link_token", { _link: id }),
      l.contact_id ? supabase.from("client_contact_details").select("phone").eq("contact_id", l.contact_id).maybeSingle() : { data: null, error: null },
      supabase.from("brand_kits").select("display_name").eq("agency_id", l.agency_id).maybeSingle(),
    ]);
    if (token.error && toErrorCode(token.error) !== "not_allowed") throw token.error;
    if (details.error) throw details.error;
    if (kit.error) throw kit.error;
    if (token.data) {
      const language = l.language === "ar" ? "ar" : "en";
      const url = approvalUrl(publicEnv().siteUrl, language, token.data);
      const text = approvalMessage(language, { contact: l.contact_name, agency: kit.data?.display_name ?? "", count: total, url });
      access = { url, whatsapp: whatsappUrl(details.data?.phone ?? null, text) };
    }
  }
  return {
    id: l.id,
    contactName: l.contact_name,
    state,
    preview: l.preview_status === "ready" || l.preview_status === "failed" ? l.preview_status : "preparing",
    expiresAt: l.expires_at,
    answered: items.data.filter((i) => i.decision).length,
    total,
    access,
  };
}

// One version of a post as it was sent, or as an approval was recorded for it.
export type PostVersion = {
  number: number;
  createdAt: string;
  scheduledOn: string | null;
  scheduledTime: string | null;
  // Null for an approval recorded without a link.
  linkId: string | null;
  contactName: string | null;
  outcome: "waiting" | "approved" | "changes" | "withdrawn" | "expired";
  via: "link" | "recorded" | null;
  recordedBy: string | null;
  note: string | null;
  decidedAt: string | null;
};

// Every version of a post, the newest first, with what became of it.
export async function listPostHistory(postId: string): Promise<PostVersion[]> {
  if (!isUuid(postId)) return [];
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from("post_revisions")
    .select(
      "number, created_at, scheduled_on, scheduled_time, approval_items(decision, note, decided_at, decided_via, recorded_by, approval_links(id, contact_name, withdrawn_at, expired_at, expires_at))",
    )
    .eq("post_id", postId)
    .order("number", { ascending: false });
  if (error) throw error;
  const people = [...new Set(data.flatMap((v) => v.approval_items?.recorded_by ?? []))];
  const names = new Map<string, string | null>();
  if (people.length > 0) {
    const profiles = await supabase.from("profiles").select("id, full_name").in("id", people);
    if (profiles.error) throw profiles.error;
    for (const p of profiles.data) names.set(p.id, p.full_name);
  }
  return data.flatMap((v) => {
    // A version is made together with its one item.
    const item = v.approval_items;
    if (!item) return [];
    const link = item.approval_links;
    const outcome = (item.decision as Decision | null) ?? (link && ended(link)) ?? "waiting";
    return [
      {
        number: v.number,
        createdAt: v.created_at,
        scheduledOn: v.scheduled_on,
        scheduledTime: hhmm(v.scheduled_time),
        linkId: link?.id ?? null,
        contactName: link?.contact_name ?? null,
        outcome,
        via: item.decided_via as PostVersion["via"],
        recordedBy: item.recorded_by ? (names.get(item.recorded_by) ?? null) : null,
        note: item.note,
        decidedAt: item.decided_at,
      },
    ];
  });
}
