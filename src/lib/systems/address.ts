import { checkedUrl, isAllowedHost } from "@/lib/website/guard";

/** The site a person means by what they typed or pasted as their Odoo address, or null when it cannot be used. */
export function odooOrigin(raw: string): string | null {
  const typed = raw.trim();
  try {
    const url = checkedUrl(/^[a-z][a-z0-9+.-]*:\/\//i.test(typed) ? typed : `https://${typed}`);
    return url.protocol === "https:" || isAllowedHost(url) ? url.origin : null;
  } catch {
    return null;
  }
}
