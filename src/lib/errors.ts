export type ErrorCode =
  | "not_authenticated"
  | "not_allowed"
  | "invalid_input"
  | "not_found"
  | "already_member"
  | "invitation_invalid"
  | "invitation_email_mismatch"
  | "email_unconfirmed"
  | "last_owner"
  | "file_too_large"
  | "unsupported_type"
  | "parse_failed"
  | "rate_limited"
  | "invalid_credentials"
  | "email_taken"
  | "weak_password"
  | "same_password"
  | "limit_runs"
  | "trial_ended"
  | "limit_clients"
  | "limit_seats"
  | "limit_summaries"
  | "limit_invitations"
  | "report_conflict"
  | "share_blocked"
  | "share_needs_override"
  | "brand_kit_missing"
  | "previous_step_incomplete"
  | "post_locked"
  | "post_conflict"
  | "not_approved"
  | "calendar_mixed"
  | "limit_storage"
  | "review_required"
  | "already_answered"
  | "link_unavailable"
  | "post_not_ready"
  | "agency_limit"
  | "setup_incomplete"
  | "agent_not_on_team"
  | "inputs_missing"
  | "project_busy"
  | "name_mismatch"
  | "unknown";

export type ActionResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; error: ErrorCode };

const GP_CODES = new Set<string>([
  "not_authenticated",
  "not_allowed",
  "invalid_input",
  "not_found",
  "already_member",
  "invitation_invalid",
  "invitation_email_mismatch",
  "email_unconfirmed",
  "last_owner",
  "file_too_large",
  "unsupported_type",
  "parse_failed",
  "rate_limited",
  "limit_runs",
  "trial_ended",
  "limit_clients",
  "limit_seats",
  "limit_summaries",
  "limit_invitations",
  "report_conflict",
  "share_blocked",
  "share_needs_override",
  "brand_kit_missing",
  "previous_step_incomplete",
  "post_locked",
  "post_conflict",
  "not_approved",
  "calendar_mixed",
  "limit_storage",
  "review_required",
  "already_answered",
  "link_unavailable",
  "post_not_ready",
  "agency_limit",
  "setup_incomplete",
  "agent_not_on_team",
  "inputs_missing",
  "project_busy",
  "name_mismatch",
]);

const AUTH_CODES: Record<string, ErrorCode> = {
  invalid_credentials: "invalid_credentials",
  user_already_exists: "email_taken",
  email_exists: "email_taken",
  weak_password: "weak_password",
  same_password: "same_password",
  over_email_send_rate_limit: "rate_limited",
  over_request_rate_limit: "rate_limited",
  session_not_found: "not_authenticated",
  email_not_confirmed: "email_unconfirmed",
};

export function toErrorCode(e: unknown): ErrorCode {
  if (!e || typeof e !== "object") return "unknown";
  const { message, code } = e as { message?: unknown; code?: unknown };
  if (typeof message === "string") {
    const m = /GP:([a-z_]+)/.exec(message);
    if (m && GP_CODES.has(m[1])) return m[1] as ErrorCode;
  }
  if (typeof code === "string" && code in AUTH_CODES) return AUTH_CODES[code];
  return "unknown";
}
