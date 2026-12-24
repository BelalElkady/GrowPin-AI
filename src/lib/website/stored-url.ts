const MAX_URL = 2048;

// The URL as stored with a failed read: no credentials, query or fragment, so a refused address
// never keeps a secret typed into it. Null when it is not a plain http(s) URL.
export function storableUrl(raw: string): string | null {
  if (raw.length > MAX_URL || /[\s\u0000-\u001f\u007f]/.test(raw)) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const out = `${u.protocol}//${u.host}${u.pathname}`;
  return out.length <= MAX_URL ? out : null;
}
