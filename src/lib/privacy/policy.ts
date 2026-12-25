// The privacy page (src/app/[locale]/privacy). Its text is in messages/*.json under `privacy` and must stay
// true: when what GrowPin reads, stores or shares changes, change it there, in both languages, with its date.
export const PRIVACY_EMAIL = "Hassan@growpin.co";

// Where people write about their plan. The same inbox for now.
export const CONTACT_EMAIL = PRIVACY_EMAIL;

export const PRIVACY_SECTIONS = [
  "collect",
  "use",
  "accounts",
  "systems",
  "providers",
  "sharing",
  "cookies",
  "keep",
  "delete",
  "rights",
  "security",
  "contact",
] as const;

/** Splits a section's text: a line is a paragraph, and lines in a row that start with "- " are one list. */
export function privacyBlocks(body: string): (string | string[])[] {
  const blocks: (string | string[])[] = [];
  for (const line of body.split("\n")) {
    if (!line.startsWith("- ")) {
      blocks.push(line);
      continue;
    }
    const last = blocks[blocks.length - 1];
    if (Array.isArray(last)) last.push(line.slice(2));
    else blocks.push([line.slice(2)]);
  }
  return blocks;
}
