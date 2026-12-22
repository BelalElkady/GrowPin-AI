import { safeNextPath } from "./safe-next";

// The proxy writes the address of the request here for server components, over anything the browser
// sent: a layout is given neither the path nor the query.
export const ADDRESS_HEADER = "x-growpin-address";

// Path and query, without the parameter Next.js adds to its own requests.
export function addressOf(request: { url: string }): string {
  const url = new URL(request.url);
  url.searchParams.delete("_rsc");
  return url.pathname + url.search;
}

// Where to go after signing in: the whole address asked for when it is one of this site and belongs
// to the page that asks (`path`, without the locale; a layout knows only its start), or that path.
export function returnPath(address: string | null, locale: string, path: string): string {
  const own = `/${locale}${path}`;
  const safe = safeNextPath(address, own);
  return safe.startsWith(own) && /^([/?]|$)/.test(safe.slice(own.length)) ? safe : own;
}
