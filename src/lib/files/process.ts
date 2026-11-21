import type { Json } from "@/lib/supabase/database.types";
import { type StoredError } from "./constants";
import { classifyUpload } from "./limits";
import { detectPersonalColumns, summariseTable } from "./mask";
import { parseDataFile } from "./parse-data";
import { extractDocumentText } from "./parse-document";

// The most text finish_client_document keeps; longer text is cut before it is sent.
export const MAX_TEXT_CHARS = 1_000_000;

export type DocumentOutcome =
  | { kind: "finish"; text: string; pages: number | null }
  | { kind: "fail"; code: StoredError };

export type DataOutcome =
  | { kind: "finish"; summary: Json; masked: string[]; preview: Json }
  | { kind: "fail"; code: StoredError };

// The bytes are untrusted. The parser follows the extension of the stored path, the size is
// re-checked (the object can have been replaced since registration), and any throw is a
// corrupt file, never an exception for the caller.
export async function processDocumentBytes(
  bytes: Uint8Array | null,
  path: string,
): Promise<DocumentOutcome> {
  if (!bytes) return { kind: "fail", code: "corrupt" };
  const checked = classifyUpload(path, bytes.length, "document");
  if (!checked.ok) return { kind: "fail", code: "unsupported" };
  try {
    const parsed = await extractDocumentText(
      bytes,
      checked.ext as "pdf" | "docx" | "pptx" | "txt",
    );
    if (!parsed.ok) return { kind: "fail", code: parsed.error };
    // Postgres text cannot hold NUL, and lone surrogates do not survive JSON.
    const text = parsed.text
      .replace(/\u0000/g, "")
      .slice(0, MAX_TEXT_CHARS)
      .toWellFormed();
    if (text.trim() === "") return { kind: "fail", code: "no_text" };
    return { kind: "finish", text, pages: parsed.pages };
  } catch {
    return { kind: "fail", code: "corrupt" };
  }
}

export async function processDataBytes(
  bytes: Uint8Array | null,
  path: string,
): Promise<DataOutcome> {
  if (!bytes) return { kind: "fail", code: "corrupt" };
  const checked = classifyUpload(path, bytes.length, "data");
  if (!checked.ok) return { kind: "fail", code: "unsupported" };
  try {
    const parsed = await parseDataFile(bytes, checked.ext as "csv" | "xlsx");
    if (!parsed.ok) {
      // too_many_columns has no code of its own in the RPC; the layout is unsupported.
      return {
        kind: "fail",
        code: parsed.error === "too_many_columns" ? "unsupported" : parsed.error,
      };
    }
    const personal = detectPersonalColumns(parsed.table);
    const { summary, preview } = summariseTable(parsed.table, personal);
    return {
      kind: "finish",
      summary: summary as unknown as Json,
      // Names come from the summary, where a header equal to personal data is replaced.
      masked: summary.columns.filter((c) => c.masked).map((c) => c.name),
      preview,
    };
  } catch {
    return { kind: "fail", code: "corrupt" };
  }
}
