// The files of one approval link: claim, copy each into the private preview bucket, sign the copy,
// so the client's page never needs the service key. And the upkeep of links that ended. The store is
// given in, so this logic is tested without a database. Logs hold ids and error names only: never a
// signed address, a token or a file's path.
import { sniffWorkFile } from "@/lib/files/sniff";

export type PreviewFile = { id: string; path: string };
export type PreviewJob = { linkId: string; leaseToken: string; attempt: number; expiresAt: string; files: PreviewFile[] };
export type PreviewResult = { fileId: string; path: string; signedPath: string };

export interface ApprovalStore {
  /** The next link whose files are to be copied (or whose worker died); null when there is none. */
  claim(leaseSeconds: number): Promise<PreviewJob | null>;
  /** False when the lease was lost or the link ended. */
  renew(job: PreviewJob, leaseSeconds: number): Promise<boolean>;
  /** The original file. */
  read(path: string): Promise<Uint8Array>;
  /** Stores a copy, over any earlier one. */
  write(path: string, bytes: Uint8Array, mime: string): Promise<void>;
  /** An address of the copy that lasts as long as the link: path and query only. */
  sign(path: string, expiresAt: string): Promise<string>;
  /** Records the copies and opens the link. False when the lease was lost or the link ended. */
  finish(job: PreviewJob, files: PreviewResult[]): Promise<boolean>;
  /**
   * A retry puts it back in the queue after a wait; otherwise it fails for good. `stopped` gives it
   * back at once, without using up the attempt. Does nothing without the lease.
   */
  fail(job: PreviewJob, retry: boolean, stopped?: boolean): Promise<void>;
  /** Deletes every copy under the link's folder. */
  removeLinkFiles(linkId: string): Promise<void>;
  /** Ended links whose copies still exist. */
  claimCleanup(limit: number): Promise<string[]>;
  finishCleanup(linkId: string): Promise<void>;
  /** Ends links past their date. Returns how many. */
  expire(): Promise<number>;
  /** Deletes stored files that nothing refers to any more. Returns how many. */
  removeOrphans(limit: number): Promise<number>;
}

// Renewed before each file, so it has to outlast copying one file of up to 50 MB.
export const PREVIEW_LEASE_SECONDS = 300;
export const CLEANUP_LIMIT = 5;
export const ORPHAN_LIMIT = 500;

export type PreviewOutcome = "none" | "ready" | "retry" | "failed" | "lost" | "stopped";

type Deps = { store: ApprovalStore; log?: (line: string) => void };

const errorName = (e: unknown) => (e instanceof Error ? e.name : "error");

type Copied = { end: "ready" | "lost" | "stopped" } | { end: "unsupported"; fileId: string };

export async function runApprovalPreviews(deps: Deps & { shouldStop?: () => boolean }): Promise<PreviewOutcome> {
  const { store } = deps;
  const log = deps.log ?? (() => {});
  const job = await store.claim(PREVIEW_LEASE_SECONDS);
  if (!job) return "none";
  const at = `previews ${job.linkId} attempt ${job.attempt}`;

  let stage = "renew";
  async function copy(job: PreviewJob): Promise<Copied> {
    const results: PreviewResult[] = [];
    for (const file of job.files) {
      // A link can hold hundreds of files, more than a stopping worker has time for.
      if (deps.shouldStop?.()) return { end: "stopped" };
      stage = "renew";
      if (!(await store.renew(job, PREVIEW_LEASE_SECONDS))) return { end: "lost" };
      stage = "read";
      const bytes = await store.read(file.path);
      // Decided by the bytes: a direct call can register a file the website never checked.
      const kind = sniffWorkFile(bytes);
      if (!kind) return { end: "unsupported", fileId: file.id };
      const path = `${job.linkId}/${file.id}.${kind.ext}`;
      stage = "write";
      await store.write(path, bytes, kind.mime);
      stage = "sign";
      results.push({ fileId: file.id, path, signedPath: await store.sign(path, job.expiresAt) });
    }
    stage = "finish";
    if (!(await store.finish(job, results))) return { end: "lost" };
    log(`${at}: ready (${results.length} files)`);
    return { end: "ready" };
  }

  // Tells the database how the attempt ended. When that fails too, the lease runs out and the link is
  // taken again.
  const report = async (retry: boolean, stopped = false) => {
    try {
      await store.fail(job, retry, stopped);
    } catch (e) {
      log(`${at}: not reported (${errorName(e)})`);
    }
  };

  let copied: Copied;
  try {
    copied = await copy(job);
  } catch (e) {
    const retry = job.attempt < 3;
    log(`${at}: ${stage} failed (${errorName(e)})${retry ? ", will retry" : ""}`);
    await report(retry);
    return retry ? "retry" : "failed";
  }
  switch (copied.end) {
    case "ready":
      return "ready";
    case "unsupported":
      log(`${at}: file ${copied.fileId} is of no allowed type`);
      await report(false);
      return "failed";
    case "stopped":
      log(`${at}: given back (stopping)`);
      await report(false, true);
      return "stopped";
    case "lost":
      // Another worker may hold the link now, and its copies have the same paths as ours: nothing is
      // removed here. Reporting acts only while the lease is still ours, and then frees an ended link
      // for the clean-up at once.
      log(`${at}: lease lost`);
      await report(false);
      return "lost";
  }
}

/** Deletes the copies of up to 5 ended links. Returns how many were cleared. */
export async function cleanupPreviews(deps: Deps): Promise<number> {
  const { store } = deps;
  const log = deps.log ?? (() => {});
  let cleaned = 0;
  for (const linkId of await store.claimCleanup(CLEANUP_LIMIT)) {
    try {
      await store.removeLinkFiles(linkId);
      // Only now: a link marked as cleared is never listed again.
      await store.finishCleanup(linkId);
      cleaned++;
    } catch (e) {
      // Listed again once its claim runs out.
      log(`preview clean-up of ${linkId} failed (${errorName(e)})`);
    }
  }
  return cleaned;
}

/** Ends links past their date, clears ended ones and sweeps orphans. One failing does not stop the others. */
export async function approvalUpkeep(deps: Deps): Promise<{ expired: number; cleaned: number; orphans: number }> {
  const log = deps.log ?? (() => {});
  const attempt = async (what: string, run: () => Promise<number>) => {
    try {
      return await run();
    } catch (e) {
      log(`${what} failed (${errorName(e)})`);
      return 0;
    }
  };
  const expired = await attempt("approval expiry", () => deps.store.expire());
  const cleaned = await attempt("preview clean-up", () => cleanupPreviews(deps));
  const orphans = await attempt("orphan removal", () => deps.store.removeOrphans(ORPHAN_LIMIT));
  return { expired, cleaned, orphans };
}
