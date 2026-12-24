import { readHubspotUrl } from "../env";
import { createHubspotReader } from "./hubspot";
import { createOdooReader } from "./odoo";
import type { SystemReaders } from "./read";

/** The systems GrowPin can read. */
export function systemReaders(source: Record<string, string | undefined>): SystemReaders {
  const baseUrl = readHubspotUrl(source);
  return { hubspot: createHubspotReader(baseUrl ? { baseUrl } : {}), odoo: createOdooReader() };
}
