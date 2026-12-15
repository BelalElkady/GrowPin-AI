import { createHmac, timingSafeEqual } from "node:crypto";

// Verifies the `signed_request` Meta posts to the deauthorize and data-deletion callbacks:
// `<base64url signature>.<base64url JSON payload>`, signed with HMAC-SHA256 over the payload part. It is valid
// when it matches any one of the secrets given (the Meta app's, and Instagram's when that is a separate app).
export function verifySignedRequest(signed: string, appSecret: string | readonly string[]): { userId: string } | null {
  const secrets = (typeof appSecret === "string" ? [appSecret] : appSecret).filter((s) => s.trim());
  if (secrets.length === 0) return null;
  const parts = signed.split(".");
  if (parts.length !== 2) return null;
  const [sig, payload] = parts;
  if (!sig || !payload) return null;

  const given = Buffer.from(sig, "base64url");
  const signedBy = secrets.some((secret) => {
    const expected = createHmac("sha256", secret).update(payload).digest();
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
  if (!signedBy) return null;

  let data: unknown;
  try {
    data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const { algorithm, user_id: userId } = data as { algorithm?: unknown; user_id?: unknown };
  if (algorithm !== "HMAC-SHA256") return null;
  if (typeof userId !== "string" && typeof userId !== "number") return null;
  return { userId: String(userId) };
}
