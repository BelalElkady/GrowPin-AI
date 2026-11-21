export const USER_SOURCES = [
  "verified",
  "client_provided",
  "assumption",
  "outdated",
  "missing",
] as const;

export const REF_SOURCES = [
  "from_document",
  "from_data_file",
  "from_website",
] as const;

export const FACT_SOURCES = [...USER_SOURCES, ...REF_SOURCES] as const;

export type FactSource = (typeof FACT_SOURCES)[number];
