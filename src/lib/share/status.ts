export type LinkStatus = "active" | "revoked" | "expired";

export function linkStatus(
  l: { revokedAt: string | null; expiresAt: string | null },
  now: Date = new Date(),
): LinkStatus {
  if (l.revokedAt) return "revoked";
  if (l.expiresAt && new Date(l.expiresAt).getTime() <= now.getTime()) return "expired";
  return "active";
}

// The page a client opens. The language in the path is the report's own language.
export function shareUrl(siteUrl: string, language: string, token: string): string {
  const lang = language === "ar" ? "ar" : "en";
  return `${siteUrl.replace(/\/+$/, "")}/${lang}/r/${token}`;
}

export const TOKEN_PATTERN = /^[0-9a-f]{64}$/;
