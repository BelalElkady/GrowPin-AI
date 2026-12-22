// Security headers for every page. The content policy allows what the app really loads: its own
// scripts and styles (Next inlines a few), images and fonts from itself, the Supabase project (API,
// realtime, public logos and the signed addresses of files on posts), and nothing else. Framing is refused, so another site cannot
// overlay or capture a page. In development Next also needs eval for hot reload.
export type Header = { key: string; value: string };

export function contentSecurityPolicy(supabaseUrl: string | undefined, dev: boolean): string {
  let supabase = "";
  let supabaseWs = "";
  try {
    const u = new URL(supabaseUrl ?? "");
    supabase = u.origin;
    supabaseWs = `${u.protocol === "https:" ? "wss" : "ws"}://${u.host}`;
  } catch {
    // No valid address: only the site itself is allowed.
  }
  const list = (...v: string[]) => v.filter(Boolean).join(" ");
  return [
    "default-src 'self'",
    `script-src ${list("'self'", "'unsafe-inline'", dev ? "'unsafe-eval'" : "")}`,
    "style-src 'self' 'unsafe-inline'",
    `img-src ${list("'self'", "data:", "blob:", supabase)}`,
    // Videos on posts play from file storage; blob: is for a file chosen on the device.
    `media-src ${list("'self'", "blob:", supabase)}`,
    "font-src 'self' data:",
    `connect-src ${list("'self'", supabase, supabaseWs)}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function securityHeaders(supabaseUrl: string | undefined, dev: boolean): Header[] {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(supabaseUrl, dev) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ];
}
