import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { WorkerEnv } from "../env";
import type { PdfJob, PdfStore } from "./job";

const BUCKET = "report-pdfs";

function fail(where: string, error: { message: string }): never {
  throw new Error(`pdf store ${where}: ${error.message}`);
}

// The queue (worker_*_pdf RPCs) and the private bucket, with the service role.
export function createPdfStore(env: WorkerEnv): PdfStore {
  const db: SupabaseClient<Database> = createClient<Database>(env.supabaseUrl, env.serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return {
    async claim(leaseSeconds) {
      const { data, error } = await db.rpc("worker_claim_pdf", { _lease_seconds: leaseSeconds });
      if (error) fail("claim", error);
      const r = data?.[0];
      if (!r) return null;
      return {
        id: r.export_id,
        token: r.token,
        language: r.language === "ar" ? "ar" : "en",
        agencyId: r.agency_id,
        clientId: r.client_id,
        attempt: r.attempt,
        leaseToken: r.lease_token,
      } satisfies PdfJob;
    },

    async finish(job, bytes) {
      const path = `${job.agencyId}/${job.clientId}/${job.id}.pdf`;
      const up = await db.storage.from(BUCKET).upload(path, bytes, { contentType: "application/pdf", upsert: true });
      if (up.error) fail("upload", up.error);
      const { data, error } = await db.rpc("worker_finish_pdf", { _id: job.id, _token: job.leaseToken, _path: path, _size: bytes.length });
      if (error) fail("finish", error);
      return data === true;
    },

    async fail(job, error, retry) {
      const { error: e } = await db.rpc("worker_fail_pdf", { _id: job.id, _token: job.leaseToken, _error: error, _retry: retry });
      if (e) fail("fail", e);
    },
  };
}
