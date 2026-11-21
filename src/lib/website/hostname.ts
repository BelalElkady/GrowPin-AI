// The host of a stored URL for display. Never the path or query, which may carry tracking data.
export function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}
