export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const DATA_FILE_MAX_BYTES = 25 * 1024 * 1024;

export type UploadKind = "document" | "data";
export type FileExt = "pdf" | "docx" | "pptx" | "txt" | "csv" | "xlsx";

const CONTENT_TYPES: Record<FileExt, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
  csv: "text/csv",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

const ALLOWED: Record<UploadKind, readonly FileExt[]> = {
  document: ["pdf", "docx", "pptx", "txt"],
  data: ["csv", "xlsx"],
};

const MAX_BYTES: Record<UploadKind, number> = {
  document: DOCUMENT_MAX_BYTES,
  data: DATA_FILE_MAX_BYTES,
};

export type ClassifyResult =
  | { ok: true; ext: FileExt; contentType: string }
  | { ok: false; error: "unsupported_type" | "file_too_large" };

// The browser-supplied MIME is untrusted and deliberately not an input.
export function classifyUpload(fileName: string, size: number, kind: UploadKind): ClassifyResult {
  const dot = fileName.lastIndexOf(".");
  const ext = dot === -1 ? "" : fileName.slice(dot + 1).toLowerCase();
  const allowed = ALLOWED[kind].find((e) => e === ext);
  if (!allowed) return { ok: false, error: "unsupported_type" };
  if (size > MAX_BYTES[kind]) return { ok: false, error: "file_too_large" };
  return { ok: true, ext: allowed, contentType: CONTENT_TYPES[allowed] };
}

export function objectPath(agencyId: string, clientId: string, ext: FileExt): string {
  return `${agencyId}/${clientId}/${crypto.randomUUID()}.${ext}`;
}
