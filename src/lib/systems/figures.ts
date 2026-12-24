// The sales totals of a connected CRM or ERP: the only thing GrowPin keeps from it. Plain functions,
// shared by the worker, which makes them, and the website, which shows them.

export type Provider = "hubspot" | "odoo";
export const PROVIDER_NAMES: Record<Provider, string> = { hubspot: "HubSpot", odoo: "Odoo" };

/** One currency. `count` is how many deals had an amount in it. An unknown currency is "?". */
export type Money = { currency: string; value: number; count: number };
/** `count` also has the deals without an amount. */
export type Slice = { count: number; money: Money[] };
export type Part = "pipeline" | "closed" | "revenue" | "products";
export type Named = { name: string; money: Money[] };
export type SystemFigures = {
  version: 1;
  provider: Provider;
  /** The period of everything but the open deals, which are those open now. YYYY-MM-DD. */
  from: string;
  to: string;
  open: { pipeline: string | null; stage: string; slice: Slice }[] | null;
  /** Every month of the period, oldest first. */
  months: { month: string; won: Slice; lost: Slice }[] | null;
  /** 0 to 1; null when nothing was closed. */
  winRate: number | null;
  averageSale: Money[];
  /** Average days from created to won. */
  cycleDays: number | null;
  closed: number;
  /** Too few closed deals to plan on. */
  fewDeals: boolean;
  revenue: { month: string; money: Money[] }[] | null;
  products: Named[] | null;
  categories: Named[] | null;
  unavailable: { part: Part; reason: "not_offered" | "access_missing" }[];
  /** Some deals or stages are not in the totals. */
  incomplete: boolean;
};

export type Deal = {
  amount: number | null;
  currency: string | null;
  pipeline: string | null;
  stage: string;
  created: string | null;
  closed: string | null;
  state: "open" | "won" | "lost";
};

export const FEW_DEALS = 20;
export const MAX_STAGES = 100;
// The table takes 64 KB of figures as Postgres writes them, which is up to a fifth longer than this.
const MAX_BYTES = 50_000;
/** The systems people can connect. Odoo joins with its reader. */
export const PROVIDERS: readonly Provider[] = ["hubspot"];
const DAY_MS = 86_400_000;

// The last 12 full months and the current one so far, in UTC.
export function periodOf(now: Date): { from: string; to: string; months: string[] } {
  const months = Array.from({ length: 13 }, (_, i) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 12 + i, 1)).toISOString().slice(0, 7),
  );
  return { from: `${months[0]}-01`, to: now.toISOString().slice(0, 10), months };
}

function add(money: Money[], currency: string, value: number): void {
  const m = money.find((x) => x.currency === currency);
  if (m) {
    m.value += value;
    m.count++;
  } else money.push({ currency, value, count: 1 });
}

function put(slice: Slice, d: Deal): void {
  slice.count++;
  if (d.amount !== null && Number.isFinite(d.amount)) add(slice.money, d.currency || "?", d.amount);
}

const largest = (s: Slice) => Math.max(0, ...s.money.map((m) => m.value));
const time = (v: string | null) => (v ? Date.parse(v) : Number.NaN);

// The totals of a system that hands over its deals one by one. It has no orders, so revenue and products
// are not offered: a won deal is not revenue.
export function figuresFromDeals(provider: Provider, deals: Iterable<Deal>, now: Date, incomplete: boolean): SystemFigures {
  const { from, to, months } = periodOf(now);
  const byMonth = new Map(months.map((month) => [month, { month, won: { count: 0, money: [] } as Slice, lost: { count: 0, money: [] } as Slice }]));
  const stages = new Map<string, { pipeline: string | null; stage: string; slice: Slice }>();
  const won: Slice = { count: 0, money: [] };
  let lost = 0;
  let days = 0;
  let timed = 0;
  for (const d of deals) {
    if (d.state === "open") {
      const key = JSON.stringify([d.pipeline, d.stage]);
      let s = stages.get(key);
      if (!s) stages.set(key, (s = { pipeline: d.pipeline, stage: d.stage, slice: { count: 0, money: [] } }));
      put(s.slice, d);
      continue;
    }
    const closed = time(d.closed);
    const month = Number.isFinite(closed) ? byMonth.get(new Date(closed).toISOString().slice(0, 7)) : undefined;
    if (!month) continue;
    put(month[d.state], d);
    if (d.state === "lost") {
      lost++;
      continue;
    }
    put(won, d);
    const took = closed - time(d.created);
    if (took >= 0) {
      days += took / DAY_MS;
      timed++;
    }
  }
  const all = [...stages.values()].sort((a, b) => largest(b.slice) - largest(a.slice) || b.slice.count - a.slice.count);
  const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
  let room = MAX_BYTES - bytes([[...byMonth.values()], won.money]);
  const cut = all.findIndex((s, i) => i >= MAX_STAGES || (room -= bytes(s)) < 0);
  const open = cut < 0 ? all : all.slice(0, cut);
  const closed = won.count + lost;
  return {
    version: 1,
    provider,
    from,
    to,
    open,
    months: [...byMonth.values()],
    winRate: closed ? won.count / closed : null,
    averageSale: won.money.map((m) => ({ ...m, value: m.value / m.count })),
    cycleDays: timed ? Math.round(days / timed) : null,
    closed,
    fewDeals: closed < FEW_DEALS,
    revenue: null,
    products: null,
    categories: null,
    unavailable: [
      { part: "revenue", reason: "not_offered" },
      { part: "products", reason: "not_offered" },
    ],
    incomplete: incomplete || open.length < all.length,
  };
}

/** Several slices as one, each currency on its own. */
export function sumSlices(slices: Slice[]): Slice {
  const out: Slice = { count: 0, money: [] };
  for (const s of slices) {
    out.count += s.count;
    for (const m of s.money) {
      const same = out.money.find((x) => x.currency === m.currency);
      if (same) {
        same.value += m.value;
        same.count += m.count;
      } else out.money.push({ ...m });
    }
  }
  return out;
}

/** Nothing at all was found: most likely the key sees only its own deals. */
export function isEmpty(f: SystemFigures): boolean {
  return !f.open?.length && f.closed === 0 && !f.revenue?.some((r) => r.money.length > 0);
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const list = (v: unknown, ok: (x: Obj) => boolean) => Array.isArray(v) && v.every((x) => obj(x) && ok(x));
const money = (v: unknown) => list(v, (m) => typeof m.currency === "string" && num(m.value) && num(m.count));
const slice = (v: unknown) => obj(v) && num(v.count) && money(v.money);
const named = (v: unknown) => v === null || list(v, (n) => typeof n.name === "string" && money(n.money));

// What the database holds, or null when it is not figures.
export function readFigures(v: unknown): SystemFigures | null {
  const ok =
    obj(v) &&
    v.version === 1 &&
    (v.provider === "hubspot" || v.provider === "odoo") &&
    typeof v.from === "string" &&
    typeof v.to === "string" &&
    (v.open === null || list(v.open, (o) => typeof o.stage === "string" && (o.pipeline === null || typeof o.pipeline === "string") && slice(o.slice))) &&
    (v.months === null || list(v.months, (m) => typeof m.month === "string" && slice(m.won) && slice(m.lost))) &&
    (v.winRate === null || num(v.winRate)) &&
    money(v.averageSale) &&
    (v.cycleDays === null || num(v.cycleDays)) &&
    num(v.closed) &&
    (v.revenue === null || list(v.revenue, (r) => typeof r.month === "string" && money(r.money))) &&
    named(v.products) &&
    named(v.categories) &&
    list(v.unavailable, (u) => typeof u.part === "string" && typeof u.reason === "string");
  return ok ? (v as unknown as SystemFigures) : null;
}
