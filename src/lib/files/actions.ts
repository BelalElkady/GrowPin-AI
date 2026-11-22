"use server";

import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import { dispatchDigest } from "@/lib/jobs/dispatch";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DATA_KINDS } from "./constants";
import { type UploadKind, classifyUpload } from "./limits";
import { processDataBytes, processDocumentBytes } from "./process";

const BUCKET = "client-files";
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PATH =
  /^[0-9a-f-]{36}\/([0-9a-f-]{36})\/[0-9a-f-]{36}\.(pdf|docx|pptx|txt|csv|xlsx)$/;

type Supabase = Awaited<ReturnType<typeof createSupabaseServerClient>>;

// The parser follows the extension of the stored object, never a stored or sent MIME.
function pathExt(path: unknown, clientId: string, kind: UploadKind) {
  if (typeof path !== "string") return null;
  const m = PATH.exec(path);
  if (!m || m[1] !== clientId) return null;
  const checked = classifyUpload(path, 0, kind);
  return checked.ok ? checked.ext : null;
}

// Removes an object left behind by a failed registration, unless a row already owns it.
async function discardUnregistered(supabase: Supabase, path: string) {
  const [d, f] = await Promise.all([
    supabase.from("client_documents").select("id").eq("storage_path", path),
    supabase.from("client_data_files").select("id").eq("storage_path", path),
  ]);
  if (d.error || f.error) return;
  if ((d.data?.length ?? 0) + (f.data?.length ?? 0) > 0) return;
  await supabase.storage.from(BUCKET).remove([path]);
}

// Queues an AI digest of a parsed file. Never fails the upload: a digest that cannot be
// requested or dispatched stays pending (or absent) and can be retried from the file list.
async function queueDigest(supabase: Supabase, kind: "document" | "data_file", id: string) {
  try {
    const { data: digestId, error } = await supabase.rpc("request_digest", { _kind: kind, _id: id });
    if (error || !digestId) return { ok: false as const, error: toErrorCode(error) };
    const sent = await dispatchDigest(digestId);
    if (!sent.ok) console.error("digest dispatch failed", sent.error);
    return { ok: true as const };
  } catch {
    return { ok: false as const, error: "unknown" as const };
  }
}

// A failed download (or a throw while reading it) gives null, which processes as corrupt.
async function download(supabase: Supabase, path: string) {
  try {
    const { data, error } = await supabase.storage.from(BUCKET).download(path);
    if (error || !data) return null;
    return new Uint8Array(await data.arrayBuffer());
  } catch {
    return null;
  }
}

export async function processDocumentAction(
  rawLocale: Locale,
  clientId: string,
  path: string,
  fileName: string,
): Promise<ActionResult<{ id: string }>> {
  const locale = resolveLocale(rawLocale);
  if (
    !isUuid(clientId) ||
    typeof fileName !== "string" ||
    fileName.length < 1 ||
    fileName.length > 255
  )
    return { ok: false, error: "invalid_input" };
  const ext = pathExt(path, clientId, "document");
  if (!ext || ext === "csv" || ext === "xlsx")
    return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };

  const { data: id, error } = await supabase.rpc("register_client_document", {
    _client: clientId,
    _path: path,
    _file_name: fileName,
  });
  if (error || !id) {
    await discardUnregistered(supabase, path);
    return { ok: false, error: toErrorCode(error) };
  }

  let outcome = await processDocumentBytes(await download(supabase, path), path);
  // A finish that throws or is refused falls back to a failed row, once.
  if (outcome.kind === "finish") {
    let code: ReturnType<typeof toErrorCode> | null = null;
    try {
      const res = await supabase.rpc("finish_client_document", {
        _id: id,
        _text: outcome.text,
        // The RPC takes null for formats without pages; the generated type omits it.
        _pages: outcome.pages as number,
      });
      if (res.error) code = toErrorCode(res.error);
    } catch {
      code = "unknown";
    }
    if (code) {
      if (code === "not_allowed" || code === "not_authenticated")
        return { ok: false, error: code };
      outcome = { kind: "fail", code: "corrupt" };
    }
  }
  if (outcome.kind === "fail") {
    const res = await supabase.rpc("fail_client_document", {
      _id: id,
      _error: outcome.code,
    });
    if (res.error) return { ok: false, error: toErrorCode(res.error) };
  } else await queueDigest(supabase, "document", id);
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: { id } };
}

export async function processDataFileAction(
  rawLocale: Locale,
  clientId: string,
  path: string,
  fileName: string,
  kind: string,
  periodStart: string | null,
  periodEnd: string | null,
): Promise<ActionResult<{ id: string }>> {
  const locale = resolveLocale(rawLocale);
  const period = (v: unknown) =>
    v === null || (typeof v === "string" && DATE.test(v));
  if (
    !isUuid(clientId) ||
    typeof fileName !== "string" ||
    fileName.length < 1 ||
    fileName.length > 255 ||
    typeof kind !== "string" ||
    !(DATA_KINDS as readonly string[]).includes(kind) ||
    !period(periodStart) ||
    !period(periodEnd)
  )
    return { ok: false, error: "invalid_input" };
  const ext = pathExt(path, clientId, "data");
  if (ext !== "csv" && ext !== "xlsx")
    return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };

  const { data: id, error } = await supabase.rpc("register_client_data_file", {
    _client: clientId,
    _path: path,
    _file_name: fileName,
    _kind: kind,
    ...(periodStart ? { _period_start: periodStart } : {}),
    ...(periodEnd ? { _period_end: periodEnd } : {}),
  });
  if (error || !id) {
    await discardUnregistered(supabase, path);
    return { ok: false, error: toErrorCode(error) };
  }

  let outcome = await processDataBytes(await download(supabase, path), path);
  if (outcome.kind === "finish") {
    let code: ReturnType<typeof toErrorCode> | null = null;
    try {
      const res = await supabase.rpc("finish_client_data_file", {
        _id: id,
        _summary: outcome.summary,
        _masked: outcome.masked,
        _preview: outcome.preview,
      });
      if (res.error) code = toErrorCode(res.error);
    } catch {
      code = "unknown";
    }
    if (code) {
      if (code === "not_allowed" || code === "not_authenticated")
        return { ok: false, error: code };
      outcome = { kind: "fail", code: "unsupported" };
    }
  }
  if (outcome.kind === "fail") {
    const res = await supabase.rpc("fail_client_data_file", {
      _id: id,
      _error: outcome.code,
    });
    if (res.error) return { ok: false, error: toErrorCode(res.error) };
  } else await queueDigest(supabase, "data_file", id);
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: { id } };
}

export async function deleteFileAction(
  rawLocale: Locale,
  kind: "document" | "data",
  id: string,
): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(id) || (kind !== "document" && kind !== "data"))
    return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const { data: path, error } =
    kind === "document"
      ? await supabase.rpc("delete_client_document", { _id: id })
      : await supabase.rpc("delete_client_data_file", { _id: id });
  if (error || !path) return { ok: false, error: toErrorCode(error) };
  const removed = await supabase.storage.from(BUCKET).remove([path]);
  // The row is gone either way; a leftover object is reported, not hidden.
  if (removed.error) console.error("client file object not removed", path);
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}

export async function retryDigestAction(
  rawLocale: Locale,
  kind: "document" | "data",
  id: string,
): Promise<ActionResult> {
  const locale = resolveLocale(rawLocale);
  if (!isUuid(id) || (kind !== "document" && kind !== "data"))
    return { ok: false, error: "invalid_input" };
  const supabase = await createSupabaseServerClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, error: "not_authenticated" };
  const res = await queueDigest(supabase, kind === "document" ? "document" : "data_file", id);
  if (!res.ok) return res;
  revalidatePath(`/${locale}/app`, "layout");
  return { ok: true, data: undefined };
}
