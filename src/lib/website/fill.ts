// Where the reading of a new project's website stands, as the Business step shows it.
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { type WebsiteAnswers, onlyValid } from "./answers";
import { storableUrl } from "./stored-url";

export type WebsiteFill =
  /** Nothing to show: no website. */
  | { state: "none" }
  /** This address has not been read yet; the page asks for it. */
  | { state: "start" }
  | { state: "reading" }
  | { state: "ready"; snapshotId: string; answers: WebsiteAnswers }
  /** The website could not be read; `reason` is the reader's code. */
  | { state: "unreadable"; reason: string }
  /** The website was read, but no answers came of it. */
  | { state: "failed" };

// A reading has at most 30 seconds, and the summary queue is usually free: past these the page stops
// waiting and offers to try again.
export const READING_MS = 60_000;
export const ANSWERS_MS = 3 * 60_000;

type Read = { url: string; started_at: string };
type Snapshot = { id: string; url: string; status: string; error: string | null; fetched_at: string };
type Job = { status: string; facts: unknown; updated_at: string };

const age = (at: string, now: number) => now - new Date(at).getTime();

export function fillState(website: string | null, read: Read | null, snapshots: Snapshot[], job: Job | null, now: number): WebsiteFill {
  if (!website) return { state: "none" };
  if (!read || read.url !== website) return { state: "start" };
  const snapshot = currentSnapshot(website, read, snapshots);
  if (!snapshot) return { state: age(read.started_at, now) > READING_MS ? "failed" : "reading" };
  if (snapshot.status !== "ok") return { state: "unreadable", reason: snapshot.error ?? "unreachable" };
  // The answers are asked for right after the reading is stored.
  if (!job) return { state: age(snapshot.fetched_at, now) > READING_MS ? "failed" : "reading" };
  if (job.status === "ok") return { state: "ready", snapshotId: snapshot.id, answers: onlyValid(job.facts) };
  return { state: job.status === "failed" || age(job.updated_at, now) > ANSWERS_MS ? "failed" : "reading" };
}

// The newest result of this reading. An older reading of another address may finish after it.
export function currentSnapshot<T extends Snapshot>(website: string, read: Read, snapshots: T[]): T | undefined {
  return snapshots.find(
    (s) => new Date(s.fetched_at) >= new Date(read.started_at) && s.url === (s.status === "ok" ? website : storableUrl(website)),
  );
}

// RLS decides what the caller sees.
export async function getWebsiteFill(clientId: string, website: string | null): Promise<WebsiteFill> {
  if (!website) return { state: "none" };
  const supabase = await createSupabaseServerClient();
  const [read, snapshots] = await Promise.all([
    supabase.from("website_reads").select("url, started_at").eq("client_id", clientId).maybeSingle(),
    supabase
      .from("website_snapshots")
      .select("id, url, status, error, fetched_at")
      .eq("client_id", clientId)
      .order("fetched_at", { ascending: false })
      .limit(5),
  ]);
  const found = read.data && currentSnapshot(website, read.data, snapshots.data ?? []);
  const job = found
    ? (await supabase.from("digests").select("status, facts, updated_at").eq("snapshot_id", found.id).maybeSingle()).data
    : null;
  return fillState(website, read.data, snapshots.data ?? [], job, Date.now());
}
