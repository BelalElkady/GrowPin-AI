// The host of a stored URL for display. Never the path or query, which may carry tracking data.
export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

// A source label with the host appended when there is one, never a dangling separator.
export function labelWithHost(label: string, url: string): string {
  const host = hostnameOf(url);
  return host ? `${label} · ${host}` : label;
}
