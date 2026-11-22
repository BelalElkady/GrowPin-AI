export type AiErrorCode =
  | "not_configured"
  | "rate_limited"
  | "credits"
  | "refused"
  | "upstream"
  | "network"
  | "timeout"
  | "truncated"
  | "invalid_output"
  | "bad_request";

export function mapHttpError(status: number): AiErrorCode {
  if (status === 401) return "not_configured";
  if (status === 402) return "credits";
  if (status === 403) return "refused";
  if (status === 408) return "timeout";
  if (status === 429) return "rate_limited";
  if (status >= 400 && status < 500) return "bad_request";
  return "upstream";
}
