// A small, hand-written, linear-time XML start-tag tokenizer used to vet untrusted OOXML
// parts before a lenient parser (exceljs) sees them. No regular expressions run over file
// content, every tag is bounded, and anything it cannot classify is rejected.

export const MAX_TAG_BYTES = 4096;
const MAX_NAME_LENGTH = 64;
const MAX_ATTRIBUTES = 32;

export type ScanFailureCode = "corrupt" | "too_many_rows" | "too_many_columns";

export class ScanFailure extends Error {
  constructor(readonly code: ScanFailureCode) {
    super(code);
  }
}

export type Attribute = readonly [name: string, value: string];

export function attr(attrs: readonly Attribute[], name: string): string | undefined {
  for (const a of attrs) if (a[0] === name) return a[1];
  return undefined;
}

const isSpace = (c: number) => c === 32 || c === 9 || c === 10 || c === 13;
const isNameStart = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 58;
const isNameChar = (c: number) => isNameStart(c) || (c >= 48 && c <= 57) || c === 45 || c === 46;

// Visits every start tag (name, attributes and the offset of its "<") in document order. Text, comments, processing
// instructions and CDATA are skipped; DOCTYPE and other declarations are rejected.
export function scanStartTags(xml: string, onTag: (name: string, attrs: readonly Attribute[], pos: number) => void): void {
  const fail = (): never => {
    throw new ScanFailure("corrupt");
  };
  const n = xml.length;
  let pos = xml.indexOf("<");
  while (pos !== -1) {
    const next = xml.charCodeAt(pos + 1);
    if (next === 33 /* ! */) {
      if (xml.startsWith("<!--", pos)) {
        const end = xml.indexOf("-->", pos + 4);
        if (end === -1) fail();
        pos = xml.indexOf("<", end + 3);
      } else if (xml.startsWith("<![CDATA[", pos)) {
        const end = xml.indexOf("]]>", pos + 9);
        if (end === -1) fail();
        pos = xml.indexOf("<", end + 3);
      } else {
        fail();
      }
      continue;
    }
    if (next === 63 /* ? */) {
      const end = xml.indexOf("?>", pos + 2);
      if (end === -1) fail();
      pos = xml.indexOf("<", end + 2);
      continue;
    }
    const limit = Math.min(n, pos + MAX_TAG_BYTES);
    if (next === 47 /* / */) {
      let j = pos + 2;
      while (j < limit && xml.charCodeAt(j) !== 62) j++;
      if (j >= limit) fail();
      pos = xml.indexOf("<", j + 1);
      continue;
    }
    let j = pos + 1;
    const readName = (): string => {
      const start = j;
      if (j >= limit || !isNameStart(xml.charCodeAt(j))) fail();
      while (j < limit && isNameChar(xml.charCodeAt(j))) j++;
      if (j - start > MAX_NAME_LENGTH) fail();
      return xml.slice(start, j);
    };
    const name = readName();
    const attrs: Attribute[] = [];
    for (;;) {
      const hadSpace = j < limit && isSpace(xml.charCodeAt(j));
      while (j < limit && isSpace(xml.charCodeAt(j))) j++;
      if (j >= limit) fail();
      const c = xml.charCodeAt(j);
      if (c === 62) {
        j++;
        break;
      }
      if (c === 47) {
        if (xml.charCodeAt(j + 1) !== 62) fail();
        j += 2;
        break;
      }
      if (!hadSpace || attrs.length >= MAX_ATTRIBUTES) fail();
      const key = readName();
      while (j < limit && isSpace(xml.charCodeAt(j))) j++;
      if (xml.charCodeAt(j) !== 61) fail();
      j++;
      while (j < limit && isSpace(xml.charCodeAt(j))) j++;
      const quote = xml.charCodeAt(j);
      if (quote !== 34 && quote !== 39) fail();
      j++;
      const valueStart = j;
      while (j < limit && xml.charCodeAt(j) !== quote) {
        if (xml.charCodeAt(j) === 60) fail(); // "<" is not allowed in an attribute value
        j++;
      }
      if (j >= limit) fail();
      if (attrs.some((a) => a[0] === key)) fail(); // duplicate attribute
      attrs.push([key, xml.slice(valueStart, j)]);
      j++;
    }
    onTag(name, attrs, pos);
    pos = xml.indexOf("<", j);
  }
}
