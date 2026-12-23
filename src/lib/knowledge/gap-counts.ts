import { computeGaps, type FactRow } from "./gaps";

// 17 fields per client: 50 clients stay well under PostgREST's 1000-row cap.
export const GAP_CHUNK_SIZE = 50;

export type FactRowWithClient = FactRow & { client_id: string };

// Fetches facts in chunks of client ids so no single query can be truncated.
export async function countGapsChunked(
  clientIds: string[],
  fetchRows: (ids: string[]) => Promise<FactRowWithClient[]>,
  chunkSize = GAP_CHUNK_SIZE,
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  for (let i = 0; i < clientIds.length; i += chunkSize) {
    const ids = clientIds.slice(i, i + chunkSize);
    const byClient = new Map<string, FactRow[]>();
    for (const r of await fetchRows(ids)) {
      const list = byClient.get(r.client_id) ?? [];
      list.push({ field: r.field, value: r.value, source: r.source });
      byClient.set(r.client_id, list);
    }
    for (const id of ids) out.set(id, computeGaps(byClient.get(id) ?? []).length);
  }
  return out;
}
