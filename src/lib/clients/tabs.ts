// The sections of a client's page, one tab each. The tab is in the address (`?tab=`), so a link can
// open one; a hash alone cannot, as the server never sees it.
export const CLIENT_TABS = ["overview", "content", "profile", "contacts"] as const;
export type ClientTab = (typeof CLIENT_TABS)[number];

export function parseClientTab(raw: string | string[] | undefined): ClientTab {
  return CLIENT_TABS.find((tab) => tab === raw) ?? "overview";
}

// Without the locale, which next-intl's Link and router add.
export function clientTabHref(agencyId: string, clientId: string, tab: ClientTab, hash?: string): string {
  const query = tab === "overview" ? "" : `?tab=${tab}`;
  return `/app/${agencyId}/projects/${clientId}${query}${hash ? `#${hash}` : ""}`;
}
