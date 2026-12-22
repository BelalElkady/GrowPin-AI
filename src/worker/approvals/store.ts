import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
import type { WorkerEnv } from "../env";
import type { ApprovalStore, PreviewFile } from "./job";

const ORIGINALS = "work-files";
const COPIES = "approval-previews";
const PAGE = 100;
// For one request. Reading, writing and signing one file together stay inside its 300 s lease.
export const STORAGE_TIMEOUT_MS = 90_000;
const LINK_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Storage and database messages can name a file, so they stay out of the message.
function fail(where: string): never {
  throw new Error(`approval store ${where} failed`);
}

// Aborts a request, its answer's body included, that takes longer than `ms`: a stalled copy would
// otherwise outlive its lease and hold the only copying slot.
const timedFetch =
  (ms: number): typeof fetch =>
  (input, init) => {
    const limit = AbortSignal.timeout(ms);
    return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, limit]) : limit });
  };

// The queue (worker_* RPCs) and the two private buckets, with the service role.
export function createApprovalStore(env: WorkerEnv, o: { db?: SupabaseClient<Database>; timeoutMs?: number } = {}): ApprovalStore {
  const db =
    o.db ??
    createClient<Database>(env.supabaseUrl, env.serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: timedFetch(o.timeoutMs ?? STORAGE_TIMEOUT_MS) },
    });
  async function emptyFolder(folder: string): Promise<void> {
    const bucket = db.storage.from(COPIES);
    // Always the first page: what was on it is gone by the next turn.
    for (;;) {
      const { data, error } = await bucket.list(folder, { limit: PAGE });
      if (error) fail("list");
      if (!data.length) return;
      // A folder has no id.
      for (const sub of data.filter((o) => o.id === null)) await emptyFolder(`${folder}/${sub.name}`);
      const paths = data.filter((o) => o.id !== null).map((o) => `${folder}/${o.name}`);
      if (!paths.length) continue;
      const removed = await bucket.remove(paths);
      // Nothing removed would list the same page for ever.
      if (removed.error || !removed.data.length) fail("remove");
    }
  }

  return {
    async claim(leaseSeconds) {
      const { data, error } = await db.rpc("worker_claim_previews", { _lease_seconds: leaseSeconds });
      if (error) fail("claim");
      const r = data?.[0];
      if (!r) return null;
      return { linkId: r.link_id, leaseToken: r.lease_token, attempt: r.attempt, expiresAt: r.expires_at, files: r.files as PreviewFile[] };
    },

    async renew(job, leaseSeconds) {
      const { data, error } = await db.rpc("worker_renew_previews", { _link: job.linkId, _token: job.leaseToken, _lease_seconds: leaseSeconds });
      if (error) fail("renew");
      return data === true;
    },

    async read(path) {
      try {
        const { data, error } = await db.storage.from(ORIGINALS).download(path);
        if (!error) return new Uint8Array(await data.arrayBuffer());
      } catch {
        // A body cut off by the time limit is thrown, not returned.
      }
      fail("read");
    },

    async write(path, bytes, mime) {
      const { error } = await db.storage.from(COPIES).upload(path, bytes, { contentType: mime, upsert: true });
      if (error) fail("write");
    },

    async sign(path, expiresAt) {
      const seconds = Math.max(1, Math.ceil((Date.parse(expiresAt) - Date.now()) / 1000));
      const { data, error } = await db.storage.from(COPIES).createSignedUrl(path, seconds);
      if (error) fail("sign");
      // The worker and the browser may reach Storage at different addresses.
      const url = new URL(data.signedUrl);
      return `${url.pathname}${url.search}`;
    },

    async finish(job, files) {
      const { data, error } = await db.rpc("worker_finish_previews", {
        _link: job.linkId,
        _token: job.leaseToken,
        _files: files.map((f) => ({ file_id: f.fileId, path: f.path, signed_path: f.signedPath })) as Json,
      });
      if (error) fail("finish");
      return data === true;
    },

    async fail(job, retry, stopped = false) {
      const { error } = await db.rpc("worker_fail_previews", { _link: job.linkId, _token: job.leaseToken, _retry: retry, _stopped: stopped });
      if (error) fail("fail");
    },

    async removeLinkFiles(linkId) {
      // An empty or odd folder name would reach other links' copies.
      if (!LINK_ID.test(linkId)) fail("remove");
      await emptyFolder(linkId);
    },

    async claimCleanup(limit) {
      const { data, error } = await db.rpc("worker_claim_preview_cleanup", { _limit: limit });
      if (error) fail("claim cleanup");
      return (data ?? []).map((r) => r.link_id);
    },

    async finishCleanup(linkId) {
      const { error } = await db.rpc("worker_finish_preview_cleanup", { _link: linkId });
      if (error) fail("finish cleanup");
    },

    async expire() {
      const { data, error } = await db.rpc("worker_expire_approvals");
      if (error) fail("expire");
      return data ?? 0;
    },

    async removeOrphans(limit) {
      const { data, error } = await db.rpc("worker_orphan_objects", { _limit: limit });
      if (error) fail("orphans");
      // Through the Storage API, which deletes the files themselves and not only their rows.
      const buckets = new Map<string, string[]>();
      for (const o of data ?? []) buckets.set(o.bucket, [...(buckets.get(o.bucket) ?? []), o.path]);
      let count = 0;
      let broken = false;
      for (const [bucket, paths] of buckets) {
        const removed = await db.storage.from(bucket).remove(paths);
        if (removed.error) broken = true;
        else count += removed.data.length;
      }
      if (broken) fail("remove orphans");
      return count;
    },
  };
}
