// The agency's time zone. Post dates and times are the agency's own wall clock, so the zone only
// says which clock that is; until one is set it is UTC.
export function agencyZone(agency: { timeZone: string | null }): string {
  return agency.timeZone ?? "UTC";
}

// The zones the settings page offers. The database accepts any name Postgres knows.
export function timeZoneOptions(): string[] {
  return ["UTC", ...Intl.supportedValuesOf("timeZone").filter((z) => z !== "UTC")];
}
