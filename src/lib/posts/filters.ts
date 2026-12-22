import { z } from "zod";
import { type Channel, isChannel } from "@/lib/reports/channels";
import { POST_STATUSES, type PostStatus } from "./content";

// What the content page shows, read from the address, and the calendar arithmetic behind it. Days
// are ISO dates worked out in UTC, so no time zone moves them.

export type PostFilters = {
  clientId: string | null;
  channel: Channel | null;
  status: PostStatus | null;
  view: "month" | "list";
  month: string; // YYYY-MM
};

const MONTH = /^20\d{2}-(0[1-9]|1[0-2])$/;

// The day it is in a time zone, as YYYY-MM-DD.
export function dayIn(zone: string, at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

// `today` is today in the agency's zone, which gives the month shown when none is asked for.
export function parsePostFilters(
  searchParams: Record<string, string | string[] | undefined>,
  today: string = dayIn("UTC"),
): PostFilters {
  const one = (key: string) => {
    const v = searchParams[key];
    return typeof v === "string" ? v : "";
  };
  const client = one("client");
  const channel = one("channel");
  const status = one("status");
  const month = one("month");
  return {
    clientId: z.guid().safeParse(client).success ? client : null,
    channel: isChannel(channel) ? channel : null,
    status: POST_STATUSES.find((s) => s === status) ?? null,
    view: one("view") === "list" ? "list" : "month",
    month: MONTH.test(month) ? month : today.slice(0, 7),
  };
}

// The address of the same page showing these filters. `keep` holds what the page itself needs.
export function filtersHref(base: string, f: PostFilters, keep: Record<string, string> = {}): string {
  const p = new URLSearchParams(keep);
  if (f.clientId) p.set("client", f.clientId);
  if (f.channel) p.set("channel", f.channel);
  if (f.status) p.set("status", f.status);
  if (f.view === "list") p.set("view", f.view);
  p.set("month", f.month);
  return `${base}?${p}`;
}

const DAY_MS = 86_400_000;
const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const daysBetween = (from: string, to: string): number => Math.round((utc(to).getTime() - utc(from).getTime()) / DAY_MS);

export function shiftMonth(month: string, by: number): string {
  const d = utc(`${month}-01`);
  d.setUTCMonth(d.getUTCMonth() + by);
  return iso(d.getTime()).slice(0, 7);
}

// The month in whole weeks. `weekStart` is the first day of a week: 0 Sunday, 1 Monday, 6 Saturday.
export function monthGrid(month: string, weekStart: 0 | 1 | 6): string[] {
  const first = utc(`${month}-01`);
  const lead = (first.getUTCDay() - weekStart + 7) % 7;
  const length = (utc(`${shiftMonth(month, 1)}-01`).getTime() - first.getTime()) / DAY_MS;
  const cells = Math.ceil((lead + length) / 7) * 7;
  return Array.from({ length: cells }, (_, i) => iso(first.getTime() + (i - lead) * DAY_MS));
}
