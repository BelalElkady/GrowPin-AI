// The sales totals of a connected CRM or ERP: the only thing GrowPin keeps from it. Plain functions,
// shared by the worker, which makes them, and the website, which shows them.

export type Provider = "hubspot" | "odoo";
export const PROVIDER_NAMES: Record<Provider, string> = { hubspot: "HubSpot", odoo: "Odoo" };

/** One currency. `count` is how many deals had an amount in it (0 for orders, which are not counted). An unknown currency is "?". */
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
  /** Won and lost deals of any age that have no closing date, so they are in no month and no total. */
  undated?: number;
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
/** The systems people can connect. */
export const PROVIDERS: readonly Provider[] = ["hubspot", "odoo"];
const DAY_MS = 86_400_000;

// The last 12 full months and the current one so far, in UTC.
export function periodOf(now: Date): { from: string; to: string; months: string[] } {
  const months = Array.from({ length: 13 }, (_, i) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 12 + i, 1)).toISOString().slice(0, 7),
  );
  return { from: `${months[0]}-01`, to: now.toISOString().slice(0, 10), months };
}

function sumInto(money: Money[], currency: string, value: number, count: number): void {
  const m = money.find((x) => x.currency === currency);
  if (m) {
    m.value += value;
    m.count += count;
  } else money.push({ currency, value, count });
}

function put(slice: Slice, d: Deal): void {
  slice.count++;
  if (d.amount !== null && Number.isFinite(d.amount)) sumInto(slice.money, d.currency || "?", d.amount, 1);
}

const largest = (s: Slice) => Math.max(0, ...s.money.map((m) => m.value));
const time = (v: string | null) => (v ? Date.parse(v) : Number.NaN);

type Stage = { pipeline: string | null; stage: string; slice: Slice };
type Month = { month: string; won: Slice; lost: Slice };
const emptyMonths = (months: string[]) => new Map<string, Month>(months.map((month) => [month, { month, won: { count: 0, money: [] }, lost: { count: 0, money: [] } }]));

// The largest stages that fit; what does not makes the totals incomplete. `rest` is what is kept beside them.
function fitting(stages: Stage[], rest: unknown): { open: Stage[]; cut: boolean } {
  const all = stages.sort((a, b) => largest(b.slice) - largest(a.slice) || b.slice.count - a.slice.count);
  const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v)).length;
  let room = MAX_BYTES - bytes(rest);
  const end = all.findIndex((s, i) => i >= MAX_STAGES || (room -= bytes(s)) < 0);
  return { open: end < 0 ? all : all.slice(0, end), cut: end >= 0 };
}

// The totals of a system that hands over its deals one by one. It has no orders, so revenue and products
// are not offered: a won deal is not revenue.
export function figuresFromDeals(provider: Provider, deals: Iterable<Deal>, now: Date, incomplete: boolean): SystemFigures {
  const { from, to, months } = periodOf(now);
  const byMonth = emptyMonths(months);
  const stages = new Map<string, Stage>();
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
  const { open, cut } = fitting([...stages.values()], [[...byMonth.values()], won.money]);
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
    incomplete: incomplete || cut,
  };
}

/** One line of a system's own totals. */
export type GroupTotal = { currency: string; count: number; value: number };
type NamedTotal = { key: string; name: string; currency: string; value: number };
export type SystemGroups = {
  /** The deals. `priced`: the won ones that have an amount. `days`: their average from created to won. */
  sales: {
    open: (GroupTotal & { key: string; stage: string })[];
    won: (GroupTotal & { month: string | null; days: number | null })[];
    priced: GroupTotal[];
    lost: (GroupTotal & { month: string | null })[];
    undated: number;
  } | null;
  /** The confirmed orders. */
  sold: { revenue: { month: string | null; currency: string; value: number }[]; products: NamedTotal[]; categories: NamedTotal[] } | null;
  unavailable: SystemFigures["unavailable"];
};

function putGroup(slice: Slice, g: GroupTotal): void {
  slice.count += g.count;
  if (g.value) sumInto(slice.money, g.currency, g.value, g.count);
}

function namedTotals(rows: NamedTotal[]): Named[] {
  const out = new Map<string, Named>();
  for (const r of rows) {
    let n = out.get(r.key);
    if (!n) out.set(r.key, (n = { name: r.name, money: [] }));
    sumInto(n.money, r.currency, r.value, 0);
  }
  return [...out.values()];
}

// The totals of an Odoo, which adds up by itself. A part that could not be read is null, never 0.
export function figuresFromGroups({ sales, sold, unavailable }: SystemGroups, now: Date): SystemFigures {
  const { from, to, months } = periodOf(now);
  const byMonth = emptyMonths(months);
  const stages = new Map<string, Stage>();
  for (const o of sales?.open ?? []) {
    let s = stages.get(o.key);
    if (!s) stages.set(o.key, (s = { pipeline: null, stage: o.stage, slice: { count: 0, money: [] } }));
    putGroup(s.slice, o);
  }
  let won = 0;
  let lost = 0;
  let days = 0;
  let timed = 0;
  for (const w of sales?.won ?? []) {
    const m = byMonth.get(w.month ?? "");
    if (!m) continue;
    putGroup(m.won, w);
    won += w.count;
    if (w.days === null) continue;
    days += w.days * w.count;
    timed += w.count;
  }
  for (const l of sales?.lost ?? []) {
    const m = byMonth.get(l.month ?? "");
    if (!m) continue;
    putGroup(m.lost, l);
    lost += l.count;
  }
  const priced: Money[] = [];
  for (const p of sales?.priced ?? []) if (p.count) sumInto(priced, p.currency, p.value, p.count);
  const revenue = new Map(months.map((month) => [month, { month, money: [] as Money[] }]));
  for (const r of sold?.revenue ?? []) {
    const m = revenue.get(r.month ?? "");
    if (m) sumInto(m.money, r.currency, r.value, 0);
  }
  const kept = {
    months: sales && [...byMonth.values()],
    averageSale: priced.map((m) => ({ ...m, value: m.value / m.count })),
    revenue: sold && [...revenue.values()],
    products: sold && namedTotals(sold.products),
    categories: sold && namedTotals(sold.categories),
  };
  const { open, cut } = fitting([...stages.values()], kept);
  const closed = won + lost;
  return {
    version: 1,
    provider: "odoo",
    from,
    to,
    open: sales && open,
    ...kept,
    winRate: closed ? won / closed : null,
    cycleDays: timed ? Math.round(days / timed) : null,
    closed,
    fewDeals: sales !== null && closed < FEW_DEALS,
    unavailable,
    incomplete: cut,
    ...(sales?.undated ? { undated: sales.undated } : {}),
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
  return !f.open?.length && f.closed === 0 && !f.undated && !f.revenue?.some((r) => r.money.length > 0);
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
    (v.undated === undefined || num(v.undated)) &&
    (v.revenue === null || list(v.revenue, (r) => typeof r.month === "string" && money(r.money))) &&
    named(v.products) &&
    named(v.categories) &&
    list(v.unavailable, (u) => typeof u.part === "string" && typeof u.reason === "string");
  return ok ? (v as unknown as SystemFigures) : null;
}
