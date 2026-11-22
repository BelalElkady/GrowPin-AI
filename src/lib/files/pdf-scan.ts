// A linear, bounded pre-scan of an untrusted PDF, run before pdf.js sees it. pdf.js decodes streams
// into typed arrays without any limit (a 2 MB Flate bomb reaches gigabytes of memory that the V8
// heap limit does not cover), so every stream pdf.js could decode is found and decoded here first,
// with the same filter rules (pdf-filters.ts), under a per-stream and a total budget.
//
// How a stream is found the way pdf.js finds it: pdf.js parses an indirect object right after an
// `obj` keyword (at an xref offset, or anywhere when it rebuilds a broken xref), and a dictionary
// followed by the `stream` keyword becomes a stream. So the object after EVERY `obj` (and the
// dictionary after every `trailer`) is parsed with a port of pdf.js's lexer and parser. As a
// cross-check, every place where the bytes read `>>` (or a comment) then `stream` must have been
// reached by that parse; any other is refused. Decoded streams are checked the same way, because
// pdf.js also parses objects (and streams) out of object streams.
//
// Encrypted files (an owner password only, as payslips and statements often have) are checked for
// structure and neutralised like any other, but their stream data cannot be measured without
// decrypting it; for them the reader process's buffer guard (parse-pdf.ts) enforces the budget.
//
// What is refused (`unsupported`): a /Filter, /DecodeParms or predictor parameter given by reference, predictor
// rows over 1 MiB, more than MAX_STREAMS streams, decoded data over the budgets, and anything the
// scan cannot account for. Image streams (/Subtype /Image) and attachments (/Type /EmbeddedFile)
// are not needed for text and are not measured: their filter names are overwritten (same length,
// so offsets stay valid) with a name pdf.js does not know, so pdf.js could only ever read their raw
// bytes. The image-only filters (DCT, JPX, JBIG2, CCITT) and Brotli are overwritten the same way
// on every stream, so pdf.js never runs those decoders.

import {
  ByteInput,
  CappedOutput,
  DecodeLimit,
  decodeAscii85,
  decodeAsciiHex,
  decodeFlate,
  decodeLzw,
  decodeRunLength,
} from "./pdf-filters";

export const MAX_STREAM_DECODED_BYTES = 24 * 1024 * 1024;
export const MAX_TOTAL_DECODED_BYTES = 100 * 1024 * 1024;
export const MAX_STREAMS = 100_000;
const MAX_PREDICTOR_ROW_BYTES = 1024 * 1024;
const MAX_DEPTH = 64;
const LINE_SCAN_LIMIT = 4096;

export type PdfScanResult = { ok: true; bytes: Uint8Array } | { ok: false; reason: string };

class Refuse extends Error {}
const refuse = (reason: string): never => {
  throw new Refuse(reason);
};

// pdf.js character classes: 1 = whitespace, 2 = delimiter.
const CLS = new Uint8Array(256);
for (const c of [0, 9, 10, 12, 13, 32]) CLS[c] = 1;
for (const c of [37, 40, 41, 47, 60, 62, 91, 93, 123, 125]) CLS[c] = 2;
const cls = (c: number) => (c < 0 ? 0 : CLS[c]);
const isPdfJsWhiteSpace = (c: number) => c === 0x20 || c === 0x09 || c === 0x0d || c === 0x0a;
const hexDigit = (c: number) =>
  c >= 48 && c <= 57 ? c & 15 : (c >= 65 && c <= 70) || (c >= 97 && c <= 102) ? (c & 15) + 9 : -1;

// ---- values ---------------------------------------------------------------------------------

type Name = { t: "name"; v: string; start: number; end: number };
type Cmd = { t: "cmd"; v: string; start: number; end: number };
type Ref = { t: "ref" };
type Str = { t: "str" };
type Arr = { t: "arr"; items: Value[] };
type Dict = { t: "dict"; map: Map<string, Value> };
type Value = number | boolean | null | Name | Cmd | Ref | Str | Arr | Dict;
const EOF = { t: "eof" } as const;
const isEof = (v: unknown): v is typeof EOF => v === EOF;
type Token = number | boolean | null | Name | Cmd | Str | typeof EOF;

const isCmd = (v: unknown, cmd: string): v is Cmd =>
  typeof v === "object" && v !== null && (v as Cmd).t === "cmd" && (v as Cmd).v === cmd;
const isName = (v: unknown): v is Name => typeof v === "object" && v !== null && (v as Name).t === "name";
const isDict = (v: unknown): v is Dict => typeof v === "object" && v !== null && (v as Dict).t === "dict";
const isArr = (v: unknown): v is Arr => typeof v === "object" && v !== null && (v as Arr).t === "arr";
const isRef = (v: unknown): v is Ref => typeof v === "object" && v !== null && (v as Ref).t === "ref";

// pdf.js Dict.get(key1, key2): the first key wins when it is present at all (even as null).
function dictGet(d: Dict, k1: string, k2?: string): Value | undefined {
  const v = d.map.get(k1);
  return v === undefined && k2 !== undefined ? d.map.get(k2) : v;
}

// ---- lexer (pdf.js Lexer.getObj) ------------------------------------------------------------

class FormatError extends Error {}

class Lexer {
  pos: number; // index of the current character (pdf.js currentChar)
  constructor(
    readonly b: Uint8Array,
    start: number,
    private readonly work: { left: number },
  ) {
    this.pos = start;
  }
  get cur(): number {
    return this.pos < this.b.length ? this.b[this.pos] : -1;
  }
  next(): number {
    if (this.pos < this.b.length) this.pos++;
    if (--this.work.left < 0) refuse("parse work");
    return this.cur;
  }
  peek(): number {
    return this.pos + 1 < this.b.length ? this.b[this.pos + 1] : -1;
  }

  getObj(): Token {
    let comment = false;
    let c = this.cur;
    for (;;) {
      if (c < 0) return EOF;
      if (comment) {
        if (c === 10 || c === 13) comment = false;
      } else if (c === 37) comment = true;
      else if (cls(c) !== 1) break;
      c = this.next();
    }
    const start = this.pos;
    switch (c) {
      case 48: case 49: case 50: case 51: case 52: case 53: case 54: case 55: case 56: case 57:
      case 43: case 45: case 46:
        return this.getNumber();
      case 40:
        this.skipString();
        return { t: "str" };
      case 47:
        return this.getName();
      case 91:
        this.next();
        return { t: "cmd", v: "[", start, end: this.pos };
      case 93:
        this.next();
        return { t: "cmd", v: "]", start, end: this.pos };
      case 60:
        c = this.next();
        if (c === 60) {
          this.next();
          return { t: "cmd", v: "<<", start, end: this.pos };
        }
        this.skipHexString();
        return { t: "str" };
      case 62:
        c = this.next();
        if (c === 62) {
          this.next();
          return { t: "cmd", v: ">>", start, end: this.pos };
        }
        return { t: "cmd", v: ">", start, end: this.pos };
      case 123:
        this.next();
        return { t: "cmd", v: "{", start, end: this.pos };
      case 125:
        this.next();
        return { t: "cmd", v: "}", start, end: this.pos };
      case 41:
        this.next();
        throw new FormatError();
    }
    let s = String.fromCharCode(c);
    if (c < 32 || c > 127) {
      const p = this.peek();
      if (p >= 32 && p <= 127) {
        this.next();
        return { t: "cmd", v: s, start, end: this.pos };
      }
    }
    while ((c = this.next()) >= 0 && !cls(c)) {
      if (s.length === 128) throw new FormatError();
      s += String.fromCharCode(c);
    }
    if (s === "true") return true;
    if (s === "false") return false;
    if (s === "null") return null;
    return { t: "cmd", v: s, start, end: this.pos };
  }

  private getNumber(): number {
    let c = this.cur;
    let divisor = 0;
    let sign = 1;
    if (c === 45) {
      sign = -1;
      c = this.next();
      if (c === 45) c = this.next();
    } else if (c === 43) c = this.next();
    if (c === 10 || c === 13) do c = this.next(); while (c === 10 || c === 13);
    if (c === 46) {
      divisor = 10;
      c = this.next();
    }
    if (c < 48 || c > 57) {
      if (isPdfJsWhiteSpace(c) || c === 40 || c === 60 || c === -1) return 0;
      throw new FormatError();
    }
    let n = c - 48;
    while ((c = this.next()) >= 0) {
      if (c >= 48 && c <= 57) {
        if (divisor !== 0) divisor *= 10;
        n = n * 10 + (c - 48);
      } else if (c === 46) {
        if (divisor === 0) divisor = 1;
        else break;
      } else if (c !== 45) break; // pdf.js skips a minus sign in the middle
    }
    if (divisor !== 0) n /= divisor;
    return sign * n;
  }

  private skipString(): void {
    let depth = 1;
    let c = this.next();
    for (;;) {
      let advance = true;
      let done = false;
      switch (c) {
        case -1:
          done = true;
          break;
        case 40:
          depth++;
          break;
        case 41:
          if (--depth === 0) {
            this.next();
            done = true;
          }
          break;
        case 92:
          c = this.next();
          if (c === -1) done = true;
          else if (c >= 48 && c <= 55) {
            c = this.next();
            advance = false;
            if (c >= 48 && c <= 55) {
              c = this.next();
              if (c >= 48 && c <= 55) advance = true;
            }
          } else if (c === 13 && this.peek() === 10) this.next();
          break;
      }
      if (done) return;
      if (advance) c = this.next();
    }
  }

  private skipHexString(): void {
    let c = this.cur;
    for (;;) {
      if (c < 0) return;
      if (c === 62) {
        this.next();
        return;
      }
      c = this.next();
    }
  }

  private getName(): Name {
    const start = this.pos;
    let s = "";
    let c: number;
    while ((c = this.next()) >= 0 && !cls(c)) {
      if (c === 35) {
        c = this.next();
        if (cls(c)) {
          s += "#";
          break;
        }
        const hi = hexDigit(c);
        if (hi !== -1) {
          const first = c;
          c = this.next();
          const lo = hexDigit(c);
          if (lo === -1) {
            s += "#" + String.fromCharCode(first);
            if (cls(c)) break;
            s += String.fromCharCode(c);
            continue;
          }
          s += String.fromCharCode((hi << 4) | lo);
        } else s += "#" + String.fromCharCode(c);
      } else s += String.fromCharCode(c);
      if (s.length > 4096) throw new FormatError(); // far beyond any key we read
    }
    return { t: "name", v: s, start, end: this.pos };
  }

  /** pdf.js skipToNextLine, from the current character. */
  skipToNextLine(): void {
    let c = this.cur;
    while (c >= 0) {
      if (c === 13) {
        c = this.next();
        if (c === 10) this.next();
        return;
      }
      if (c === 10) {
        this.next();
        return;
      }
      c = this.next();
    }
  }
}

// ---- parser (pdf.js Parser.getObj, object context) -----------------------------------------

type Site = { token: number; dataStart: number; dataEnd: number; dict: Dict };

class SiteFound extends Error {
  constructor(readonly site: Site) {
    super("site");
  }
}

class Parser {
  buf1: Token | null;
  buf2: Token | null;
  constructor(
    private readonly lexer: Lexer,
    private readonly onDict: (d: Dict) => void,
  ) {
    this.buf1 = lexer.getObj();
    this.buf2 = lexer.getObj();
  }
  shift(): void {
    if (isCmd(this.buf2, "ID")) {
      this.buf1 = this.buf2;
      this.buf2 = null;
    } else {
      this.buf1 = this.buf2;
      this.buf2 = this.lexer.getObj();
    }
  }
  getObj(depth = 0): Value | typeof EOF {
    if (depth > MAX_DEPTH) refuse("nesting");
    const t = this.buf1;
    this.shift();
    if (isCmd(t, "BI")) throw new FormatError(); // an inline image cannot hide a stream we measure
    if (isCmd(t, "[")) {
      const items: Value[] = [];
      while (!isCmd(this.buf1, "]") && this.buf1 !== EOF) {
        const v = this.getObj(depth + 1);
        if (!isEof(v)) items.push(v);
      }
      if (this.buf1 === EOF) throw new FormatError();
      this.shift();
      return { t: "arr", items };
    }
    if (isCmd(t, "<<")) {
      const dict: Dict = { t: "dict", map: new Map() };
      while (!isCmd(this.buf1, ">>") && this.buf1 !== EOF) {
        if (!isName(this.buf1)) {
          this.shift();
          continue;
        }
        const key = this.buf1.v;
        this.shift();
        if (isEof(this.buf1 as Token)) break;
        const v = this.getObj(depth + 1);
        if (!isEof(v)) dict.map.set(key, v);
      }
      if (this.buf1 === EOF) throw new FormatError();
      this.onDict(dict);
      if (isCmd(this.buf2, "stream")) throw new SiteFound(this.makeSite(dict, this.buf2));
      this.shift();
      return dict;
    }
    if (typeof t === "number" && Number.isInteger(t)) {
      if (typeof this.buf1 === "number" && Number.isInteger(this.buf1) && isCmd(this.buf2, "R")) {
        this.shift();
        this.shift();
        return { t: "ref" };
      }
      return t;
    }
    return t as Value | typeof EOF;
  }

  // pdf.js makeStream: data starts after the end of line that follows `stream`; a direct /Length
  // is used only when `endstream` follows it, otherwise pdf.js searches for `endstream`. The
  // measured region is exact in the first case and runs to the end of the file otherwise (a
  // superset of anything pdf.js could use: decoders stop at their own end of data).
  private makeSite(dict: Dict, token: Cmd): Site {
    const lexer = this.lexer;
    lexer.skipToNextLine();
    const dataStart = lexer.pos;
    let dataEnd = lexer.b.length;
    const length = dictGet(dict, "Length");
    if (typeof length === "number" && Number.isInteger(length) && length >= 0 && dataStart + length <= dataEnd) {
      const probe = new Lexer(lexer.b, dataStart + length, { left: 1 << 20 });
      try {
        if (isCmd(probe.getObj(), "endstream")) dataEnd = dataStart + length;
      } catch (e) {
        if (e instanceof Refuse) throw e;
      }
    }
    return { token: token.start, dataStart, dataEnd, dict };
  }
}

// ---- finding stream sites -------------------------------------------------------------------

/** Every `stream` keyword whose preceding token can be `>>` (directly, or across a comment). */
function flaggedStreamKeywords(b: Uint8Array, work: { left: number }): number[] {
  const out: number[] = [];
  const needle = Buffer.from("stream");
  const buf = Buffer.from(b.buffer, b.byteOffset, b.byteLength);
  for (let p = buf.indexOf(needle); p !== -1; p = buf.indexOf(needle, p + 1)) {
    const after = p + 6 < b.length ? b[p + 6] : -1;
    if (after !== -1 && !cls(after)) continue;
    let j = p - 1;
    let eol = false;
    while (j >= 0 && cls(b[j]) === 1) {
      if (b[j] === 10 || b[j] === 13) eol = true;
      j--;
    }
    if (j < 0) continue;
    if (b[j] === 62) {
      out.push(p);
      continue;
    }
    if (!eol) continue;
    // The line before may end in a comment that hides `>>`: look for "%" on it.
    const stop = Math.max(-1, j - LINE_SCAN_LIMIT);
    let k = j;
    while (k > stop && b[k] !== 10 && b[k] !== 13 && b[k] !== 37) k--;
    work.left -= j - k;
    if (work.left < 0) refuse("scan work");
    if (k === stop || b[k] === 37) out.push(p);
  }
  return out;
}

function findSites(b: Uint8Array): { sites: Map<number, Site[]>; encrypted: boolean } {
  const work = { left: 8 * b.length + (4 << 20) };
  const sites = new Map<number, Site[]>();
  let encrypted = false;
  const onDict = (d: Dict) => {
    if (d.map.has("Encrypt")) encrypted = true;
  };
  const buf = Buffer.from(b.buffer, b.byteOffset, b.byteLength);
  const parseAfter = (keyword: string) => {
    const needle = Buffer.from(keyword);
    for (let i = buf.indexOf(needle); i !== -1; i = buf.indexOf(needle, i + 1)) {
      const start = i + keyword.length;
      if (start < b.length && !cls(b[start])) continue;
      // Only an array or a dictionary can lead to a stream; skip the rest cheaply.
      let j = start;
      while (j < b.length && cls(b[j]) === 1) j++;
      if (j < b.length && b[j] !== 91 && b[j] !== 60 && b[j] !== 37) continue;
      try {
        new Parser(new Lexer(b, start, work), onDict).getObj();
      } catch (e) {
        if (e instanceof SiteFound) {
          const list = sites.get(e.site.token) ?? [];
          list.push(e.site);
          sites.set(e.site.token, list);
          if (sites.size > MAX_STREAMS) refuse("too many streams");
        } else if (!(e instanceof FormatError)) throw e;
      }
    }
  };
  parseAfter("obj");
  parseAfter("trailer");
  for (const p of flaggedStreamKeywords(b, work)) if (!sites.has(p)) refuse("unaccounted stream");
  return { sites, encrypted };
}

// ---- filters --------------------------------------------------------------------------------

type Kind = "flate" | "lzw" | "a85" | "ahx" | "rl" | "identity";
const KINDS: Record<string, Kind> = {
  Fl: "flate", FlateDecode: "flate", LZW: "lzw", LZWDecode: "lzw", A85: "a85", ASCII85Decode: "a85",
  AHx: "ahx", ASCIIHexDecode: "ahx", RL: "rl", RunLengthDecode: "rl",
};
// Decoders pdf.js has but text extraction never needs (image codecs, Brotli): never let pdf.js run them.
const NEUTRALISE = new Set([
  "DCT", "DCTDecode", "JPX", "JPXDecode", "CCF", "CCITTFaxDecode", "JBIG2Decode", "BrotliDecode",
]);

type Predictor = { kind: "png" | "tiff"; colors: number; bits: number; columns: number };
type Stage = { kind: Kind; name: Name; params: Value | undefined };

const nonRef = <T extends Value | undefined>(v: T): T => (isRef(v) ? refuse("indirect filter value") : v);

function positiveInt(v: Value | undefined, fallback: number): number {
  nonRef(v);
  if (v === undefined || v === null || v === 0 || v === false) return fallback; // pdf.js `|| default`
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0) return refuse("predictor parameter");
  return v;
}

// pdf.js PredictorStream: only for Flate and LZW, only with a dictionary of parameters.
function predictorOf(params: Value | undefined): Predictor | null | "empty" {
  if (!isDict(params)) return null;
  const p = nonRef(dictGet(params, "Predictor"));
  if (p === undefined || p === null || p === 0 || p === false) return null;
  if (typeof p !== "number" || !Number.isInteger(p)) return refuse("predictor");
  if (p <= 1) return null;
  if (p !== 2 && (p < 10 || p > 15)) return "empty"; // pdf.js throws: the stream reads as empty
  const colors = positiveInt(dictGet(params, "Colors"), 1);
  const bits = positiveInt(dictGet(params, "BPC", "BitsPerComponent"), 8);
  const columns = positiveInt(dictGet(params, "Columns"), 1);
  if (columns * colors * bits > MAX_PREDICTOR_ROW_BYTES * 8) return refuse("predictor row");
  return { kind: p === 2 ? "tiff" : "png", colors, bits, columns };
}

function stagesOf(dict: Dict): Stage[] {
  const filter = nonRef(dictGet(dict, "F", "Filter"));
  const params = nonRef(dictGet(dict, "DP", "DecodeParms"));
  const stage = (name: Name, p: Value | undefined): Stage => ({ kind: KINDS[name.v] ?? "identity", name, params: p });
  if (isName(filter)) return [stage(filter, params)];
  if (!isArr(filter)) return []; // pdf.js ignores any other /Filter value
  return filter.items.map((f, i) => {
    nonRef(f);
    if (!isName(f)) return refuse("bad filter name");
    const p = isArr(params) ? params.items[i] : undefined;
    return stage(f, nonRef(p) ?? null);
  });
}

// ---- predictors (pdf.js PredictorStream.readBlockPng / readBlockTiff) -----------------------

function applyPredictor(src: Uint8Array, pred: Predictor, cap: number): Uint8Array {
  const { colors, bits, columns } = pred;
  const rowBytes = (columns * colors * bits + 7) >> 3;
  const pixBytes = (colors * bits + 7) >> 3;
  const out = new CappedOutput(cap);
  const input = new ByteInput(src, 0, src.length);
  for (;;) {
    if (pred.kind === "png") {
      const type = input.getByte();
      const raw = input.getBytes(rowBytes);
      if (raw.length === 0) break;
      const i = out.len;
      const a = out.ensure(i + rowBytes);
      let prior = i >= rowBytes ? a.subarray(i - rowBytes, i) : new Uint8Array(rowBytes);
      if (prior.length === 0) prior = new Uint8Array(rowBytes);
      const r = (k: number) => raw[k] as number; // undefined past a short last row, as in pdf.js
      let c = i;
      let s: number;
      switch (type) {
        case 0:
          for (s = 0; s < rowBytes; ++s) a[c++] = r(s);
          break;
        case 1:
          for (s = 0; s < pixBytes; ++s) a[c++] = r(s);
          for (; s < rowBytes; ++s) {
            a[c] = (a[c - pixBytes] + r(s)) & 0xff;
            c++;
          }
          break;
        case 2:
          for (s = 0; s < rowBytes; ++s) a[c++] = (prior[s] + r(s)) & 0xff;
          break;
        case 3:
          for (s = 0; s < pixBytes; ++s) a[c++] = (prior[s] >> 1) + r(s);
          for (; s < rowBytes; ++s) {
            a[c] = (((prior[s] + a[c - pixBytes]) >> 1) + r(s)) & 0xff;
            c++;
          }
          break;
        case 4:
          for (s = 0; s < pixBytes; ++s) a[c++] = prior[s] + r(s);
          for (; s < rowBytes; ++s) {
            const up = prior[s];
            const upLeft = prior[s - pixBytes];
            const left = a[c - pixBytes];
            const p = left + up - upLeft;
            const pa = Math.abs(p - left);
            const pb = Math.abs(p - up);
            const pc = Math.abs(p - upLeft);
            const u = r(s);
            if (pa <= pb && pa <= pc) a[c++] = left + u;
            else if (pb <= pc) a[c++] = up + u;
            else a[c++] = upLeft + u;
          }
          break;
        default:
          return out.bytes(); // pdf.js throws: reading stops here
      }
      out.len = i + rowBytes;
    } else {
      const t = out.len;
      const n = out.ensure(t + rowBytes);
      const a = input.getBytes(rowBytes);
      if (a.length === 0) break;
      const at = (k: number) => a[k] as number;
      let inbuf = 0;
      let outbuf = 0;
      let inbits = 0;
      let outbits = 0;
      let u = t;
      let d: number;
      if (bits === 1 && colors === 1) {
        for (d = 0; d < rowBytes; ++d) {
          let e = at(d) ^ inbuf;
          e ^= e >> 1;
          e ^= e >> 2;
          e ^= e >> 4;
          inbuf = (e & 1) << 7;
          n[u++] = e;
        }
      } else if (bits === 8) {
        for (d = 0; d < colors; ++d) n[u++] = at(d);
        for (; d < rowBytes; ++d) {
          n[u] = n[u - colors] + at(d);
          u++;
        }
      } else if (bits === 16) {
        const bytesPerPixel = colors * 2;
        for (d = 0; d < bytesPerPixel; ++d) n[u++] = at(d);
        for (; d < rowBytes; d += 2) {
          const sum =
            ((at(d) & 0xff) << 8) + (at(d + 1) & 0xff) + ((n[u - bytesPerPixel] & 0xff) << 8) +
            (n[u - bytesPerPixel + 1] & 0xff);
          n[u++] = (sum >> 8) & 0xff;
          n[u++] = sum & 0xff;
        }
      } else {
        const compArray = new Uint8Array(colors + 1);
        const bitMask = (1 << bits) - 1;
        let j = 0;
        let k = t;
        for (d = 0; d < columns; ++d) {
          for (let kk = 0; kk < colors; ++kk) {
            if (inbits < bits) {
              inbuf = (inbuf << 8) | (at(j++) & 0xff);
              inbits += 8;
            }
            compArray[kk] = (compArray[kk] + (inbuf >> (inbits - bits))) & bitMask;
            inbits -= bits;
            outbuf = (outbuf << bits) | compArray[kk];
            outbits += bits;
            if (outbits >= 8) {
              n[k++] = (outbuf >> (outbits - 8)) & 0xff;
              outbits -= 8;
            }
          }
        }
        if (outbits > 0) n[k++] = (outbuf << (8 - outbits)) + (inbuf & ((1 << (8 - outbits)) - 1));
      }
      out.len = t + rowBytes;
    }
  }
  return out.bytes();
}

// ---- measuring ------------------------------------------------------------------------------

type Budget = { decoded: number; input: number };

// Decodes a stream's filter chain the way pdf.js would and returns the final bytes, or null when
// pdf.js would read nothing more than raw file bytes (no amplifying filter).
function decodeChain(b: Uint8Array, site: Site, stages: Stage[], budget: Budget): Uint8Array | null {
  if (!stages.some((s) => s.kind !== "identity")) return null;
  let data: Uint8Array | null = null; // null: still the raw region
  for (let i = 0; i < stages.length; i++) {
    const { kind, params } = stages[i];
    if (kind === "identity") continue;
    const input = data === null ? new ByteInput(b, site.dataStart, site.dataEnd) : new ByteInput(data, 0, data.length);
    const cap = Math.min(MAX_STREAM_DECODED_BYTES, budget.decoded);
    const out = new CappedOutput(cap);
    let predictor: Predictor | null | "empty" = null;
    try {
      if (kind === "flate" || kind === "lzw") {
        if (kind === "lzw" && params !== undefined && params !== null && params !== false && params !== 0 && !isDict(params)) {
          return new Uint8Array(0); // pdf.js: params.has is not a function, the stream reads as empty
        }
        predictor = predictorOf(params);
        if (predictor === "empty") return new Uint8Array(0);
        if (kind === "flate") decodeFlate(input, out);
        else {
          const early = isDict(params) ? nonRef(dictGet(params, "EarlyChange")) : undefined;
          if (early !== undefined && early !== 0 && early !== 1) refuse("EarlyChange");
          decodeLzw(input, out, typeof early === "number" ? early : 1);
        }
      } else if (kind === "a85") decodeAscii85(input, out);
      else if (kind === "ahx") decodeAsciiHex(input, out);
      else decodeRunLength(input, out);
    } catch (e) {
      if (e instanceof DecodeLimit) refuse("decoded size");
      throw e;
    }
    if (data === null) {
      budget.input -= input.pos - site.dataStart;
      if (budget.input < 0) refuse("scan work");
    }
    data = out.bytes();
    if (predictor) {
      try {
        data = applyPredictor(data, predictor, cap);
      } catch (e) {
        if (e instanceof DecodeLimit) refuse("decoded size");
        throw e;
      }
    }
  }
  if (data === null) return null;
  budget.decoded -= data.length;
  if (budget.decoded < 0) refuse("decoded size");
  return data;
}

const signature = (d: Dict, keys: string[]) =>
  JSON.stringify(keys.map((k) => d.map.get(k) ?? "-"), (_, v) => (v instanceof Map ? [...v] : v?.t === "name" ? v.v : v));
const SIGNATURE_KEYS = ["F", "Filter", "DP", "DecodeParms", "Subtype", "Type", "Length1", "Length2", "Length3"];

export function scanPdf(input: Uint8Array): PdfScanResult {
  try {
    const { sites, encrypted } = findSites(input);
    const patched = new Uint8Array(input);
    const overwrite = (n: Name) => patched.fill(0x58 /* X */, n.start + 1, n.end);
    const budget: Budget = { decoded: MAX_TOTAL_DECODED_BYTES, input: 2 * input.length + (8 << 20) };
    for (const list of sites.values()) {
      // The same keyword reached from two different parses must mean the same stream.
      if (list.some((s) => signature(s.dict, SIGNATURE_KEYS) !== signature(list[0].dict, SIGNATURE_KEYS))) {
        refuse("ambiguous stream");
      }
      const site = list[0];
      const stagesPerParse = list.map((s) => stagesOf(s.dict));
      for (const v of ["Length1", "Length2", "Length3"]) {
        const n = dictGet(site.dict, v);
        if (typeof n === "number" && n > MAX_STREAM_DECODED_BYTES) refuse("font length");
      }
      const subtype = dictGet(site.dict, "Subtype");
      const type = dictGet(site.dict, "Type");
      const notForText =
        (isName(subtype) && subtype.v === "Image") || (isName(type) && type.v === "EmbeddedFile");
      for (const stages of stagesPerParse) {
        for (const s of stages) if (notForText || NEUTRALISE.has(s.name.v)) overwrite(s.name);
      }
      if (notForText) continue;
      const stages = stagesPerParse[0].map((s) => (NEUTRALISE.has(s.name.v) ? { ...s, kind: "identity" as const } : s));
      for (const s of stages) if (s.kind === "flate" || s.kind === "lzw") predictorOf(s.params); // validates
      // Encrypted data cannot be measured without the decryption key: for such files the reader
      // process's buffer guard (parse-pdf.ts) is the stream budget.
      if (encrypted) continue;
      const decoded = decodeChain(input, site, stages, budget);
      // pdf.js parses objects (streams included) out of object streams: none may hide there.
      if (decoded && decoded.length > 0 && flaggedStreamKeywords(decoded, { left: decoded.length + (1 << 20) }).length > 0) {
        refuse("stream inside a stream");
      }
    }
    return { ok: true, bytes: patched };
  } catch (e) {
    if (e instanceof Refuse) return { ok: false, reason: e.message };
    throw e;
  }
}
