"use server";

import { revalidatePath } from "next/cache";
import type { Locale } from "@/i18n/routing";
import { isUuid } from "@/lib/agency/queries";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { type ActionResult, toErrorCode } from "@/lib/errors";
import type { Json } from "@/lib/supabase/database.types";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { type UploadKind, classifyUpload } from "./limits";
import { detectPersonalColumns, summariseTable } from "./mask";
import { parseDataFile } from "./parse-data";
import { extractDocumentText } from "./parse-document";

const BUCKET = "client-files";
// The most text finish_client_document keeps; longer text is cut before it is sent.
const MAX_TEXT_CHARS = 1_000_000;
const DATA_KINDS = ["ad_platform", "analytics", "crm", "other"];
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const PATH =
  /^[0-9a-f-]{36}\/([0-9a-f-]{36})\/[0-9a-f-]{36}\.(pdf|docx|pptx|txt|csv|xlsx)$/;

type Supabase = Awaited<ReturnType<typeof createSupabaseServerClient>>;

// Errors the RPCs accept for a failed row. too_many_columns has no code of its own there, so
// it is stored as unsupported (the layout is not supported).
type StoredError = "no_text" | "corrupt" | "too_many_rows" | "unsupported";
const storedError = (e: string): StoredError =>
  e === "too_many_columns" ? "unsupported" : (e as StoredError);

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

async function download(supabase: Supabase, path: string) {
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error || !data) return null;
  return new Uint8Array(await data.arrayBuffer());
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

  const bytes = await download(supabase, path);
  // Storage's size at registration can be stale: the object may have been replaced since.
  const sized = bytes ? classifyUpload(path, bytes.length, "document") : null;
  let failure: StoredError | null = null;
  let text = "";
  let pages: number | null = null;
  if (!bytes) failure = "corrupt";
  else if (!sized?.ok) failure = "unsupported";
  else {
    const parsed = await extractDocumentText(bytes, ext);
    if (!parsed.ok) failure = parsed.error;
    else {
      // Postgres text cannot hold NUL, and lone surrogates do not survive JSON.
      text = parsed.text
        .replace(/\u0000/g, "")
        .slice(0, MAX_TEXT_CHARS)
        .toWellFormed();
      pages = parsed.pages;
      if (text.trim() === "") failure = "no_text";
    }
  }
  if (failure === null) {
    const res = await supabase.rpc("finish_client_document", {
      _id: id,
      _text: text,
      // The RPC takes null for formats without pages; the generated type omits it.
      _pages: pages as number,
    });
    if (res.error) {
      const code = toErrorCode(res.error);
      if (code !== "invalid_input") return { ok: false, error: code };
      failure = "corrupt";
    }
  }
  if (failure !== null) {
    const res = await supabase.rpc("fail_client_document", {
      _id: id,
      _error: failure,
    });
    if (res.error) return { ok: false, error: toErrorCode(res.error) };
  }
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
    !DATA_KINDS.includes(kind) ||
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

  const bytes = await download(supabase, path);
  const sized = bytes ? classifyUpload(path, bytes.length, "data") : null;
  let failure: StoredError | null = null;
  let result: { summary: Json; masked: string[]; preview: Json } | null = null;
  if (!bytes) failure = "corrupt";
  else if (!sized?.ok) failure = "unsupported";
  else {
    const parsed = await parseDataFile(bytes, ext);
    if (!parsed.ok) failure = storedError(parsed.error);
    else {
      const personal = detectPersonalColumns(parsed.table);
      const { summary, preview } = summariseTable(parsed.table, personal);
      result = {
        summary: summary as unknown as Json,
        // Names come from the summary, where a header equal to personal data is replaced.
        masked: summary.columns.filter((c) => c.masked).map((c) => c.name),
        preview,
      };
    }
  }
  if (result) {
    const res = await supabase.rpc("finish_client_data_file", {
      _id: id,
      _summary: result.summary,
      _masked: result.masked,
      _preview: result.preview,
    });
    if (res.error) {
      const code = toErrorCode(res.error);
      if (code !== "invalid_input") return { ok: false, error: code };
      failure = "unsupported";
    }
  }
  if (failure !== null) {
    const res = await supabase.rpc("fail_client_data_file", {
      _id: id,
      _error: failure,
    });
    if (res.error) return { ok: false, error: toErrorCode(res.error) };
  }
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
