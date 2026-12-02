import { textDirection } from "./direction";

// In right-to-left text the bidirectional algorithm reorders figures: "3-5" shows as "5-3" and
// "40%" as "%40". These helpers find each figure so it can be kept reading left to right.

// Latin, Arabic-Indic and extended Arabic-Indic digits.
const D = String.raw`[0-9٠-٩۰-۹]`;
const ONE = String.raw`[+\-−~≈]?[%$€£]?${D}+(?:[.,:/٫٬]${D}+)*(?: ?[%٪])?(?:[KMBkmbx×](?![A-Za-z]))?\+?`;
// A range is one figure: both ends and the dash between them. Digits inside a Latin word (B2B,
// GA4, 3D) are part of the word and are left alone.
const FIGURE = new RegExp(String.raw`(?<![A-Za-z0-9])${ONE}(?: ?[\-–—] ?${ONE})*(?![A-Za-z0-9])`, "g");

export type Segment = { text: string; number: boolean };

export function splitNumbers(text: string): Segment[] {
  const out: Segment[] = [];
  let at = 0;
  for (const m of text.matchAll(FIGURE)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index), number: false });
    out.push({ text: m[0], number: true });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at), number: false });
  return out;
}

const LRM = String.fromCharCode(0x200e);

// The same for places that take plain text only (PowerPoint, Excel): Arabic text gets a
// left-to-right mark on each side of every figure. Other text is returned as it is.
export function markNumbers(text: string): string {
  if (textDirection(text) !== "rtl") return text;
  return splitNumbers(text)
    .map((s) => (s.number ? `${LRM}${s.text}${LRM}` : s.text))
    .join("");
}
