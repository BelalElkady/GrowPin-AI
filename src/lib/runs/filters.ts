import { isUuid } from "@/lib/agency/queries";

export const PAGE_SIZE = 25;
const MAX_PAGE = 10_000;

const STATUSES = [
  "queued",
  "running",
  "waiting_for_input",
  "needs_revision",
  "blocked",
  "failed",
  "cancelled",
  "completed",
] as const;
export type FilterStatus = (typeof STATUSES)[number];
export const FILTER_STATUSES: readonly FilterStatus[] = STATUSES;

export type RunFilters = { status: FilterStatus | null; clientId: string | null; typeKey: string | null; page: number };

type Params = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

// Reads the Runs page's search parameters. Anything invalid is dropped, never an error.
export function parseRunFilters(p: Params): RunFilters {
  const status = first(p.status);
  const client = first(p.client);
  const type = first(p.type);
  const page = first(p.page);
  const n = page && /^[0-9]{1,6}$/.test(page) ? Number(page) : 1;
  return {
    status: STATUSES.find((s) => s === status) ?? null,
    clientId: client && isUuid(client) ? client : null,
    typeKey: type && /^[a-z][a-z0-9_]{0,39}$/.test(type) ? type : null,
    page: n >= 1 && n <= MAX_PAGE ? n : 1,
  };
}

export function runsQueryString(f: RunFilters): string {
  const q: string[] = [];
  if (f.status) q.push(`status=${f.status}`);
  if (f.clientId) q.push(`client=${f.clientId}`);
  if (f.typeKey) q.push(`type=${f.typeKey}`);
  if (f.page > 1) q.push(`page=${f.page}`);
  return q.join("&");
}
