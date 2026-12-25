import { describe, expect, it } from "vitest";
import { toErrorCode } from "@/lib/errors";

describe("toErrorCode", () => {
  it("parses GP codes from Postgres messages", () => {
    expect(toErrorCode({ message: "GP:last_owner" })).toBe("last_owner");
    expect(toErrorCode({ message: "GP:not_allowed" })).toBe("not_allowed");
    expect(toErrorCode({ message: "GP:file_too_large" })).toBe("file_too_large");
    expect(toErrorCode({ message: "GP:unsupported_type" })).toBe("unsupported_type");
    expect(toErrorCode({ message: "GP:parse_failed" })).toBe("parse_failed");
    expect(toErrorCode({ message: "GP:post_locked" })).toBe("post_locked");
    expect(toErrorCode({ message: "GP:post_conflict" })).toBe("post_conflict");
    expect(toErrorCode({ message: "GP:not_approved" })).toBe("not_approved");
  });
  it("maps Supabase auth codes", () => {
    expect(toErrorCode({ code: "invalid_credentials" })).toBe("invalid_credentials");
    expect(toErrorCode({ code: "user_already_exists" })).toBe("email_taken");
    expect(toErrorCode({ code: "email_exists" })).toBe("email_taken");
    expect(toErrorCode({ code: "weak_password" })).toBe("weak_password");
    expect(toErrorCode({ code: "email_not_confirmed" })).toBe("email_unconfirmed");
    expect(toErrorCode({ code: "same_password" })).toBe("same_password");
    expect(toErrorCode({ code: "over_email_send_rate_limit" })).toBe("rate_limited");
  });
  it("falls back to unknown", () => {
    expect(toErrorCode(new Error("boom"))).toBe("unknown");
    expect(toErrorCode({ message: "GP:bogus" })).toBe("unknown");
    expect(toErrorCode(null)).toBe("unknown");
  });
});
