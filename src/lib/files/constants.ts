// The kinds of data file a person can label an upload with (mirrors the table's check).
export const DATA_KINDS = ["ad_platform", "analytics", "crm", "other"] as const;
export type DataKind = (typeof DATA_KINDS)[number];

// Errors a failed row can carry (what the fail_* RPCs accept); each has a
// knowledge.parseErrors.<code> message.
export const PARSE_ERROR_CODES = [
  "no_text",
  "corrupt",
  "too_many_rows",
  "unsupported",
] as const;
export type StoredError = (typeof PARSE_ERROR_CODES)[number];

// The message key for a stored error; anything unknown reads as corrupt.
export function parseErrorKey(error: string | null): StoredError {
  return (PARSE_ERROR_CODES as readonly string[]).includes(error ?? "")
    ? (error as StoredError)
    : "corrupt";
}
