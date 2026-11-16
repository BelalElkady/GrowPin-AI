// Only same-site absolute paths are allowed as post-auth redirect targets.
function isSafe(path: string): boolean {
  if (!path.startsWith("/")) return false;
  if (path.startsWith("//") || path.startsWith("/\\")) return false;
  // Control characters (tab, newline...) and backslashes can be normalised by
  // browsers into "//evil.com".
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(path)) return false;
  return true;
}

export function safeNextPath(
  next: string | null | undefined,
  fallback: string,
): string {
  if (!next || typeof next !== "string") return fallback;
  if (!isSafe(next)) return fallback;
  // Encoded slashes ("/%2F%2Fevil.com") must pass the same checks once decoded.
  let decoded: string;
  try {
    decoded = decodeURIComponent(next);
  } catch {
    return fallback;
  }
  if (!isSafe(decoded)) return fallback;
  return next;
}
