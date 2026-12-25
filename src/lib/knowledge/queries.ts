import { isUuid } from "@/lib/agency/queries";
import type { DataSummary } from "@/lib/files/mask";
import { loaded } from "@/lib/supabase/loaded";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { digestCanRetry } from "./digest-stale";
import { countGapsChunked } from "./gap-counts";
import type { FactRow } from "./gaps";
import type { FactSource } from "./sources";

export type KnowledgeFact = FactRow & {
  sourceRef: Record<string, string> | null;
  updatedAt: string;
  contributorName: string;
};

export type DocumentItem = {
  id: string;
  fileName: string;
  sizeBytes: number;
  status: "pending" | "parsed" | "failed";
  error: string | null;
  pageCount: number | null;
  createdAt: string;
  // Still pending long after upload: probably stuck, so the panel offers a retry hint.
  stale: boolean;
  digest: DigestStatus;
  // Failed, never requested, or pending for too long: editors may request it again.
  digestRetry: boolean;
};

// The AI digest of a parsed file; null when none was requested.
export type DigestStatus = "pending" | "ok" | "failed" | null;

export type DataFileItem = {
  id: string;
  fileName: string;
  sizeBytes: number;
  kind: string;
  periodStart: string | null;
  periodEnd: string | null;
  status: "pending" | "parsed" | "failed";
  error: string | null;
  summary: DataSummary | null;
  maskedColumns: string[];
  preview: string[][] | null;
  createdAt: string;
  stale: boolean;
  digest: DigestStatus;
  digestRetry: boolean;
};

export type WebsiteItem = {
  id: string;
  url: string;
  status: "ok" | "failed";
  error: string | null;
  pages: { url: string; fetchedAt: string }[];
  fetchedAt: string;
};

// An ok snapshot a fact can cite.
export type SnapshotRef = { id: string; url: string; fetchedAt: string };

// Snapshot pages are attacker-shaped data (RLS lets editors write through an RPC), so only
// well-formed entries survive.
function asPages(v: unknown): WebsiteItem["pages"] {
  if (!Array.isArray(v)) return [];
  const out: WebsiteItem["pages"] = [];
  for (const p of v) {
    if (!p || typeof p !== "object") continue;
    const { url, fetchedAt } = p as Record<string, unknown>;
    if (typeof url === "string")
      out.push({ url, fetchedAt: typeof fetchedAt === "string" ? fetchedAt : "" });
  }
  return out;
}

function asRef(v: unknown): Record<string, string> | null {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, string>)
    : null;
}


const COLUMN_TYPES = ["number", "date", "text"];
const isStr = (v: unknown): v is string => typeof v === "string";
const isNum = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);

// The summary and preview are written by the browser's session through an RPC that accepts any
// JSON, so the page trusts only well-formed data and drops anything else.
function asSummary(v: unknown): DataSummary | null {
  if (!v || typeof v !== "object") return null;
  const { rowCount, columns } = v as Record<string, unknown>;
  if (!isNum(rowCount) || !Array.isArray(columns)) return null;
  const out: DataSummary["columns"] = [];
  for (const c of columns) {
    if (!c || typeof c !== "object") return null;
    const o = c as Record<string, unknown>;
    if (!isStr(o.name) || !isStr(o.type) || !COLUMN_TYPES.includes(o.type))
      return null;
    out.push({
      name: o.name,
      type: o.type as DataSummary["columns"][number]["type"],
      masked: o.masked === true,
      ...(isNum(o.distinct) ? { distinct: o.distinct } : {}),
      ...(isNum(o.total) ? { total: o.total } : {}),
      ...(isStr(o.min) ? { min: o.min } : {}),
      ...(isStr(o.max) ? { max: o.max } : {}),
    });
  }
  return { rowCount, columns: out };
}

function asPreview(v: unknown): string[][] | null {
  if (!Array.isArray(v)) return null;
  const rows: string[][] = [];
  for (const r of v) {
    if (!Array.isArray(r) || !r.every(isStr)) return null;
    rows.push(r);
  }
  return rows;
}

// A row pending for more than this is shown with a hint to delete and upload again.
const STALE_MS = 2 * 60 * 1000;
const isStale = (status: string, createdAt: string) =>
  asStatus(status) === "pending" &&
  Date.now() - new Date(createdAt).getTime() > STALE_MS;

const asStatus = (v: string): "pending" | "parsed" | "failed" =>
  v === "parsed" || v === "failed" ? v : "pending";

// RLS decides which clients' facts the caller sees.
export async function getClientKnowledge(clientId: string): Promise<{
  facts: KnowledgeFact[];
  documents: DocumentItem[];
  dataFiles: DataFileItem[];
  website: WebsiteItem | null;
  snapshots: SnapshotRef[];
}> {
  const empty = {
    facts: [],
    documents: [],
    dataFiles: [],
    website: null,
    snapshots: [],
  };
  if (!isUuid(clientId)) return empty;
  const supabase = await createSupabaseServerClient();
  const { data } = loaded(await supabase
    .from("client_facts")
    .select("field, value, source, source_ref, updated_at, contributed_by")
    .eq("client_id", clientId));
  const rows = data ?? [];
  const ids = [...new Set(rows.map((r) => r.contributed_by))];
  const names = new Map<string, string>();
  if (ids.length > 0) {
    const { data: profiles } = loaded(await supabase
      .from("profiles")
      .select("id, full_name")
      .in("id", ids));
    for (const p of profiles ?? []) names.set(p.id, p.full_name ?? "");
  }
  const citedIds = rows
    .filter((r) => r.source === "from_website")
    .map((r) => asRef(r.source_ref)?.snapshot_id)
    .filter((v): v is string => typeof v === "string" && isUuid(v));
  const [docs, files, latestSnap, okSnaps, citedSnaps, digestRows] = await Promise.all([
    supabase
      .from("client_documents")
      .select(
        "id, file_name, size_bytes, parse_status, parse_error, page_count, created_at",
      )
      .eq("client_id", clientId)
      .order("created_at", { ascending: false }),
    supabase
      .from("client_data_files")
      .select(
        "id, file_name, size_bytes, kind, period_start, period_end, parse_status, parse_error, summary, masked_columns, parsed_preview, created_at",
      )
      .eq("client_id", clientId)
      .order("created_at", { ascending: false }),
    // The page text is never selected: the panel needs only the outcome and the page list.
    supabase
      .from("website_snapshots")
      .select("id, url, status, error, pages, fetched_at")
      .eq("client_id", clientId)
      .order("fetched_at", { ascending: false })
      .limit(1),
    // The picker lists ok reads only; the filter comes before the limit so recent failures
    // cannot push ok reads out of it.
    supabase
      .from("website_snapshots")
      .select("id, url, fetched_at")
      .eq("client_id", clientId)
      .eq("status", "ok")
      .order("fetched_at", { ascending: false })
      .limit(20),
    // A cited read older than the limit still resolves, so its label renders.
    citedIds.length > 0
      ? supabase
          .from("website_snapshots")
          .select("id, url, fetched_at")
          .eq("client_id", clientId)
          .in("id", citedIds)
      : Promise.resolve({ data: [] as { id: string; url: string; fetched_at: string }[], error: null }),
    supabase.from("digests").select("document_id, data_file_id, status, updated_at").eq("client_id", clientId),
  ]);
  [docs, files, latestSnap, okSnaps, citedSnaps, digestRows].forEach(loaded);
  const digestRow = (key: "document_id" | "data_file_id", id: string) =>
    (digestRows.data ?? []).find((g) => g[key] === id);
  const digestOf = (key: "document_id" | "data_file_id", id: string): DigestStatus => {
    const st = digestRow(key, id)?.status;
    return st === "ok" || st === "failed" || st === "pending" ? st : null;
  };
  const retryOf = (key: "document_id" | "data_file_id", id: string) =>
    digestCanRetry(digestOf(key, id), digestRow(key, id)?.updated_at ?? null);
  const latest = (latestSnap.data ?? [])[0];
  const snapshots = [...(okSnaps.data ?? [])];
  for (const c of citedSnaps.data ?? [])
    if (!snapshots.some((s) => s.id === c.id)) snapshots.push(c);
  return {
    ...empty,
    website: latest
      ? {
          id: latest.id,
          url: latest.url,
          status: latest.status === "ok" ? "ok" : "failed",
          error: latest.error,
          pages: asPages(latest.pages),
          fetchedAt: latest.fetched_at,
        }
      : null,
    snapshots: snapshots.map((r) => ({ id: r.id, url: r.url, fetchedAt: r.fetched_at })),
    documents: (docs.data ?? []).map(
      (d): DocumentItem => ({
        id: d.id,
        fileName: d.file_name,
        sizeBytes: Number(d.size_bytes ?? 0),
        status: asStatus(d.parse_status),
        error: d.parse_error,
        pageCount: d.page_count,
        createdAt: d.created_at,
        stale: isStale(d.parse_status, d.created_at),
        digest: digestOf("document_id", d.id),
        digestRetry: retryOf("document_id", d.id),
      }),
    ),
    dataFiles: (files.data ?? []).map(
      (f): DataFileItem => ({
        id: f.id,
        fileName: f.file_name,
        sizeBytes: Number(f.size_bytes ?? 0),
        kind: f.kind,
        periodStart: f.period_start,
        periodEnd: f.period_end,
        status: asStatus(f.parse_status),
        error: f.parse_error,
        summary: asSummary(f.summary),
        maskedColumns: (f.masked_columns ?? []).filter(isStr),
        preview: asPreview(f.parsed_preview),
        createdAt: f.created_at,
        stale: isStale(f.parse_status, f.created_at),
        digest: digestOf("data_file_id", f.id),
        digestRetry: retryOf("data_file_id", f.id),
      }),
    ),
    facts: rows.map((r) => ({
      field: r.field,
      value: r.value,
      source: r.source as FactSource,
      sourceRef: asRef(r.source_ref),
      updatedAt: r.updated_at,
      contributorName: names.get(r.contributed_by) ?? "",
    })),
  };
}

export async function gapCountsFor(
  clientIds: string[],
): Promise<Map<string, number>> {
  if (clientIds.length === 0) return new Map();
  const supabase = await createSupabaseServerClient();
  return countGapsChunked(clientIds, async (ids) => {
    const { data } = loaded(await supabase
      .from("client_facts")
      .select("client_id, field, value, source")
      .in("client_id", ids));
    return (data ?? []).map((r) => ({
      client_id: r.client_id,
      field: r.field,
      value: r.value,
      source: r.source as FactSource,
    }));
  });
}
