// A small, hand-written, linear-time XML tokenizer for the OOXML parts the XLSX reader needs.
// No regular expressions run over file content, every construct is length-bounded, nesting is
// capped, and anything it cannot classify (DOCTYPE, unterminated constructs, mismatched tags,
// unknown entities) is rejected as corrupt.

export const MAX_TAG_CHARS = 1024 * 1024; // one start or end tag, attributes included
export const MAX_TEXT_CHARS = 1024 * 1024; // one text node, comment, CDATA section or processing instruction
export const MAX_NAME_LENGTH = 256;
export const MAX_ATTRIBUTES = 64;
export const MAX_DEPTH = 64;

export class ScanFailure extends Error {
  readonly code = "corrupt" as const;
  constructor() {
    super("corrupt");
  }
}

const fail = (): never => {
  throw new ScanFailure();
};

/** A start tag. Valid only during the callback that receives it. */
export type Tag = {
  readonly name: string;
  /** The name without its namespace prefix. */
  readonly local: string;
  /** The first attribute with this exact (qualified) name, entity-decoded, cut to `maxChars`. */
  attr(name: string, maxChars?: number): string | undefined;
  /** The first attribute whose name ends with `:suffix` (for prefixed names such as r:id). */
  attrWithPrefix(suffix: string): string | undefined;
};

export type XmlHandler = {
  /** `depth` is the number of open ancestors (0 for the root). Self-closing tags get a matching close. */
  open?(tag: Tag, depth: number): void;
  close?(local: string, depth: number): void;
  /** Raw text between tags (`cdata` false; decode with `decodeText`) or a CDATA section's content. */
  text?(xml: string, start: number, end: number, cdata: boolean): void;
};

const isSpace = (c: number) => c === 32 || c === 9 || c === 10 || c === 13;
const isNameStart = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 58;
const isNameChar = (c: number) => isNameStart(c) || (c >= 48 && c <= 57) || c === 45 || c === 46;

// Drops a high surrogate left alone by a cut, so no lone surrogate reaches JSON or Postgres.
export function cut(s: string, max: number): string {
  if (s.length <= max) return s;
  const c = s.charCodeAt(max - 1);
  return s.slice(0, c >= 0xd800 && c <= 0xdbff ? max - 1 : max);
}

function decodeEntity(xml: string, start: number, end: number): string {
  const len = end - start;
  if (xml.charCodeAt(start) === 35 /* # */) {
    const hex = xml.charCodeAt(start + 1) === 120; /* x */
    let i = start + (hex ? 2 : 1);
    if (i >= end || end - i > (hex ? 6 : 7)) fail();
    let cp = 0;
    for (; i < end; i++) {
      const c = xml.charCodeAt(i);
      let d = -1;
      if (c >= 48 && c <= 57) d = c - 48;
      else if (hex && c >= 97 && c <= 102) d = c - 87;
      else if (hex && c >= 65 && c <= 70) d = c - 55;
      if (d < 0) fail();
      cp = cp * (hex ? 16 : 10) + d;
    }
    if (cp === 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) fail();
    return String.fromCodePoint(cp);
  }
  if (len === 3 && xml.startsWith("amp", start)) return "&";
  if (len === 2 && xml.startsWith("lt", start)) return "<";
  if (len === 2 && xml.startsWith("gt", start)) return ">";
  if (len === 4 && xml.startsWith("quot", start)) return '"';
  if (len === 4 && xml.startsWith("apos", start)) return "'";
  return fail();
}

/**
 * Decodes `xml[start, end)` as XML text: the five XML entities and numeric character references
 * (unless `cdata`), and line endings (CR LF and a lone CR become LF, as XML parsers do; a CR written
 * as `&#13;` stays). Stops once `maxChars` characters are produced; a cut never leaves a lone high
 * surrogate. Work is bounded by the span; unknown entities are corrupt.
 */
export function decodeText(xml: string, start: number, end: number, maxChars = Infinity, cdata = false): string {
  const parts: string[] = [];
  // One character beyond the cap is kept so `cut` can see a surrogate pair split at the cap.
  const keep = maxChars + 1;
  let produced = 0;
  let seg = start;
  let i = start;
  const flush = (to: number) => {
    if (to > seg && produced < keep) {
      parts.push(xml.slice(seg, Math.min(to, seg + (keep - produced))));
      produced += to - seg;
    }
  };
  while (i < end && produced < keep) {
    const c = xml.charCodeAt(i);
    if (c === 13 /* CR */) {
      flush(i);
      parts.push("\n");
      produced++;
      i += xml.charCodeAt(i + 1) === 10 && i + 1 < end ? 2 : 1;
      seg = i;
      continue;
    }
    if (c !== 38 /* & */ || cdata) {
      i++;
      continue;
    }
    flush(i);
    let semi = i + 1;
    const limit = Math.min(end, i + 12);
    while (semi < limit && xml.charCodeAt(semi) !== 59 /* ; */) semi++;
    if (semi >= limit) fail();
    const ch = decodeEntity(xml, i + 1, semi);
    parts.push(ch);
    produced += ch.length;
    i = seg = semi + 1;
  }
  flush(end);
  return cut(parts.length === 1 ? parts[0] : parts.join(""), maxChars);
}

class TagView implements Tag {
  name = "";
  local = "";
  xml = "";
  count = 0;
  // [nameStart, nameEnd, valueStart, valueEnd] per attribute
  readonly spans = new Int32Array(MAX_ATTRIBUTES * 4);

  private find(match: (s: number, e: number) => boolean): number {
    for (let k = 0; k < this.count; k++) if (match(this.spans[k * 4], this.spans[k * 4 + 1])) return k;
    return -1;
  }

  private value(k: number, maxChars?: number): string | undefined {
    return k < 0 ? undefined : decodeText(this.xml, this.spans[k * 4 + 2], this.spans[k * 4 + 3], maxChars);
  }

  attr(name: string, maxChars?: number): string | undefined {
    return this.value(
      this.find((s, e) => e - s === name.length && this.xml.startsWith(name, s)),
      maxChars,
    );
  }

  attrWithPrefix(suffix: string): string | undefined {
    const tail = ":" + suffix;
    return this.value(this.find((s, e) => e - s > tail.length && this.xml.startsWith(tail, e - tail.length)));
  }
}

/** Walks `xml` once, in document order. Throws ScanFailure on anything malformed. */
export function scanXml(xml: string, handler: XmlHandler): void {
  const n = xml.length;
  const stack: string[] = [];
  const tag = new TagView();
  tag.xml = xml;
  let pos = 0;

  const readName = (j: number, limit: number): number => {
    if (j >= limit || !isNameStart(xml.charCodeAt(j))) fail();
    const start = j;
    while (j < limit && isNameChar(xml.charCodeAt(j))) j++;
    if (j - start > MAX_NAME_LENGTH) fail();
    return j;
  };
  const localOf = (name: string) => name.slice(name.lastIndexOf(":") + 1);
  const skipTo = (marker: string, from: number): number => {
    const end = xml.indexOf(marker, from);
    if (end === -1 || end - from > MAX_TEXT_CHARS) fail();
    return end + marker.length;
  };

  while (pos < n) {
    const lt = xml.indexOf("<", pos);
    const textEnd = lt === -1 ? n : lt;
    if (textEnd > pos) {
      if (textEnd - pos > MAX_TEXT_CHARS) fail();
      handler.text?.(xml, pos, textEnd, false);
    }
    if (lt === -1) break;
    pos = lt;
    const next = xml.charCodeAt(pos + 1);
    if (next === 33 /* ! */) {
      if (xml.startsWith("<!--", pos)) {
        pos = skipTo("-->", pos + 4);
      } else if (xml.startsWith("<![CDATA[", pos)) {
        const end = skipTo("]]>", pos + 9);
        if (stack.length === 0) fail();
        handler.text?.(xml, pos + 9, end - 3, true);
        pos = end;
      } else {
        fail(); // DOCTYPE and other declarations
      }
      continue;
    }
    if (next === 63 /* ? */) {
      pos = skipTo("?>", pos + 2);
      continue;
    }
    const limit = Math.min(n, pos + MAX_TAG_CHARS);
    if (next === 47 /* / */) {
      const nameEnd = readName(pos + 2, limit);
      let j = nameEnd;
      while (j < limit && isSpace(xml.charCodeAt(j))) j++;
      if (j >= limit || xml.charCodeAt(j) !== 62) fail();
      const name = stack.pop();
      if (name === undefined || nameEnd - (pos + 2) !== name.length || !xml.startsWith(name, pos + 2)) fail();
      handler.close?.(localOf(name as string), stack.length);
      pos = j + 1;
      continue;
    }
    const nameEnd = readName(pos + 1, limit);
    const name = xml.slice(pos + 1, nameEnd);
    let j = nameEnd;
    let count = 0;
    let selfClosing = false;
    for (;;) {
      const hadSpace = j < limit && isSpace(xml.charCodeAt(j));
      while (j < limit && isSpace(xml.charCodeAt(j))) j++;
      if (j >= limit) fail();
      const c = xml.charCodeAt(j);
      if (c === 62 /* > */) {
        j++;
        break;
      }
      if (c === 47 /* / */) {
        if (xml.charCodeAt(j + 1) !== 62) fail();
        j += 2;
        selfClosing = true;
        break;
      }
      if (!hadSpace || count >= MAX_ATTRIBUTES) fail();
      const keyStart = j;
      j = readName(j, limit);
      const keyEnd = j;
      while (j < limit && isSpace(xml.charCodeAt(j))) j++;
      if (j >= limit || xml.charCodeAt(j) !== 61 /* = */) fail();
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
      const at = count * 4;
      tag.spans[at] = keyStart;
      tag.spans[at + 1] = keyEnd;
      tag.spans[at + 2] = valueStart;
      tag.spans[at + 3] = j;
      count++;
      j++;
    }
    if (stack.length >= MAX_DEPTH) fail();
    tag.name = name;
    tag.local = localOf(name);
    tag.count = count;
    const depth = stack.length;
    handler.open?.(tag, depth);
    if (selfClosing) handler.close?.(tag.local, depth);
    else stack.push(name);
    pos = j;
  }
  if (stack.length !== 0) fail(); // unclosed elements
}
