// The unread count shown on the bell: nothing for none, "99+" beyond 99.
export function badgeText(unread: number): string {
  if (unread <= 0) return "";
  return unread > 99 ? "99+" : String(unread);
}
