import { isUuid } from "@/lib/agency/queries";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { computeGaps, type FactRow } from "./gaps";
import type { FactSource } from "./sources";

export type KnowledgeFact = FactRow & {
  sourceRef: Record<string, string> | null;
  updatedAt: string;
  contributorName: string;
};

// Placeholders: Tasks 7 and 9 fill these in.
export type DocumentItem = {
  id: string;
  fileName: string;
  sizeBytes: number;
  status: "pending" | "parsed" | "failed";
  error: string | null;
  pageCount: number | null;
  createdAt: string;
};

export type DataFileItem = {
  id: string;
  fileName: string;
  kind: string;
  periodStart: string | null;
  periodEnd: string | null;
  status: "pending" | "parsed" | "failed";
  error: string | null;
  summary: unknown | null;
  maskedColumns: string[];
  preview: string[][] | null;
  createdAt: string;
};

export type WebsiteItem = {
  id: string;
  url: string;
  status: "ok" | "failed";
  error: string | null;
  pages: { url: string; fetchedAt: string }[];
  fetchedAt: string;
};

function asRef(v: unknown): Record<string, string> | null {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, string>)
    : null;
}

// RLS decides which clients' facts the caller sees.
export async function getClientKnowledge(clientId: string): Promise<{
  facts: KnowledgeFact[];
  documents: DocumentItem[];
  dataFiles: DataFileItem[];
  website: WebsiteItem | null;
}> {
  const empty = { facts: [], documents: [], dataFiles: [], website: null };
  if (!isUuid(clientId)) return empty;
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("client_facts")
    .select("field, value, source, source_ref, updated_at, contributed_by")
    .eq("client_id", clientId);
  const rows = data ?? [];
  const ids = [...new Set(rows.map((r) => r.contributed_by))];
  const names = new Map<string, string>();
  if (ids.length > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, full_name")
      .in("id", ids);
    for (const p of profiles ?? []) names.set(p.id, p.full_name ?? "");
  }
  return {
    ...empty,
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
  const out = new Map<string, number>();
  if (clientIds.length === 0) return out;
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("client_facts")
    .select("client_id, field, value, source")
    .in("client_id", clientIds);
  const byClient = new Map<string, FactRow[]>();
  for (const r of data ?? []) {
    const list = byClient.get(r.client_id) ?? [];
    list.push({ field: r.field, value: r.value, source: r.source as FactSource });
    byClient.set(r.client_id, list);
  }
  for (const id of clientIds)
    out.set(id, computeGaps(byClient.get(id) ?? []).length);
  return out;
}
