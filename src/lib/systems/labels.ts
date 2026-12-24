// Emails and phone numbers do not belong in the names of stages and products, but people type them there.
const EMAIL = /[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[^\s@<>()[\],;:"']+/gu;
const NUMBER = /[+(]*\p{Nd}[\p{Nd}\s()./-]*\p{Nd}/gu;
const YEARS_OR_DATE = /^(19|20)\d{2}\s*[-/]\s*((19|20)\d{2}|\d{1,2}[-/]\d{1,2})$/;
const HIDDEN = "[hidden]";
const MAX_CHARS = 80;

// A name typed in someone's CRM, as one short line without contact details. It stays data: whoever puts
// it in a prompt says so.
export function cleanLabel(raw: string): string {
  const line = raw.replace(/[\s\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu, " ").trim();
  const masked = line
    .replace(EMAIL, HIDDEN)
    .replace(NUMBER, (m) => ((m.match(/\p{Nd}/gu) ?? []).length < 8 || YEARS_OR_DATE.test(m) ? m : HIDDEN));
  return [...masked].slice(0, MAX_CHARS).join("").trim() || "?";
}
