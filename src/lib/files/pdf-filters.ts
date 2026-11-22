// Decoders for the PDF stream filters that can amplify data (Flate, LZW, ASCII85, ASCIIHex,
// RunLength), ported from the pdf.js build that unpdf ships so the pre-scan measures exactly what
// pdf.js would decode: the same lenient header, Huffman and end-of-data rules, the same output for
// truncated input. Every decoder writes into a capped buffer and throws DecodeLimit past the cap,
// so a bomb costs at most `cap` bytes and time linear in its input. Nothing here allocates more
// than the cap plus a few small fixed tables.

export class DecodeLimit extends Error {
  constructor() {
    super("decoded size limit");
  }
}

/** Bytes `[pos, end)` of `bytes`, read one at a time; -1 past the end (pdf.js getByte). */
export class ByteInput {
  constructor(
    readonly bytes: Uint8Array,
    public pos: number,
    readonly end: number,
  ) {}
  getByte(): number {
    return this.pos < this.end ? this.bytes[this.pos++] : -1;
  }
  /** Up to `n` bytes (fewer at the end), as pdf.js getBytes(n) on a plain stream. */
  getBytes(n: number): Uint8Array {
    const start = this.pos;
    this.pos = Math.min(this.end, start + n);
    return this.bytes.subarray(start, this.pos);
  }
}

/** A growable output buffer that refuses to grow past `cap` bytes. */
export class CappedOutput {
  buf = new Uint8Array(4096);
  len = 0;
  constructor(readonly cap: number) {}
  /** Makes room for `total` bytes (the new length) and returns the buffer. */
  ensure(total: number): Uint8Array {
    if (total > this.cap) throw new DecodeLimit();
    if (total > this.buf.length) {
      let size = this.buf.length;
      while (size < total) size *= 2;
      const next = new Uint8Array(Math.min(size, this.cap));
      next.set(this.buf.subarray(0, this.len));
      this.buf = next;
    }
    return this.buf;
  }
  bytes(): Uint8Array {
    return this.buf.subarray(0, this.len);
  }
}

// ---- Flate (pdf.js FlateStream) -------------------------------------------------------------

const CODE_LEN_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
// Includes pdf.js's entries for the invalid symbols 286 and 287 (length 258).
const LENGTH_DECODE = [
  3, 4, 5, 6, 7, 8, 9, 10, 65547, 65549, 65551, 65553, 131091, 131095, 131099, 131103, 196643, 196651,
  196659, 196667, 262211, 262227, 262243, 262259, 327811, 327843, 327875, 327907, 258, 258, 258,
];
const DIST_DECODE = [
  1, 2, 3, 4, 65541, 65543, 131081, 131085, 196625, 196633, 262177, 262193, 327745, 327777, 393345, 393409,
  459009, 459137, 524801, 525057, 590849, 591361, 657409, 658433, 724993, 727041, 794625, 798721, 868353,
  876545,
];

type HuffmanTable = [Int32Array, number];

// pdf.js generateHuffmanTable: no completeness check, over-subscribed codes simply overwrite.
function huffmanTable(lengths: ArrayLike<number>): HuffmanTable {
  const n = lengths.length;
  let maxLen = 0;
  for (let i = 0; i < n; i++) if (lengths[i] > maxLen) maxLen = lengths[i];
  const size = 1 << maxLen;
  const codes = new Int32Array(size);
  for (let len = 1, code = 0, skip = 2; len <= maxLen; ++len, code <<= 1, skip <<= 1) {
    for (let val = 0; val < n; ++val) {
      if (lengths[val] === len) {
        let code2 = 0;
        let t = code;
        for (let i = 0; i < len; ++i) {
          code2 = (code2 << 1) | (t & 1);
          t >>= 1;
        }
        for (let i = code2; i < size; i += skip) codes[i] = (len << 16) | val;
        ++code;
      }
    }
  }
  return [codes, maxLen];
}

const FIXED_LIT = huffmanTable(
  Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8)),
);
// pdf.js leaves the invalid distance symbols 30 and 31 out of the fixed table (they are errors).
const FIXED_DIST = huffmanTable(Array.from({ length: 30 }, () => 5));

class FlateFormatError extends Error {}

export function decodeFlate(input: ByteInput, out: CappedOutput): void {
  const cmf = input.getByte();
  const flg = input.getByte();
  // pdf.js throws in the constructor and the stream becomes empty.
  if (cmf === -1 || flg === -1 || (cmf & 15) !== 8 || ((cmf << 8) + flg) % 31 !== 0 || flg & 32) return;
  let codeBuf = 0;
  let codeSize = 0;
  const getBits = (bits: number): number => {
    while (codeSize < bits) {
      const b = input.getByte();
      if (b === -1) throw new FlateFormatError();
      codeBuf |= b << codeSize;
      codeSize += 8;
    }
    const v = codeBuf & ((1 << bits) - 1);
    codeBuf >>= bits;
    codeSize -= bits;
    return v;
  };
  const getCode = ([codes, maxLen]: HuffmanTable): number => {
    while (codeSize < maxLen) {
      const b = input.getByte();
      if (b === -1) break;
      codeBuf |= b << codeSize;
      codeSize += 8;
    }
    const code = codes[codeBuf & ((1 << maxLen) - 1)];
    const len = code >> 16;
    if (len < 1 || codeSize < len) throw new FlateFormatError();
    codeBuf >>= len;
    codeSize -= len;
    return code & 0xffff;
  };

  let eof = false;
  try {
    while (!eof) {
      let hdr: number;
      try {
        hdr = getBits(3);
      } catch {
        return;
      }
      if (hdr & 1) eof = true;
      hdr >>= 1;
      if (hdr === 0) {
        const b0 = input.getByte();
        const b1 = b0 === -1 ? -1 : input.getByte();
        const b2 = b1 === -1 ? -1 : input.getByte();
        const b3 = b2 === -1 ? -1 : input.getByte();
        if (b3 === -1) return;
        const blockLen = b0 | (b1 << 8);
        const check = b2 | (b3 << 8);
        if (check !== (~blockLen & 0xffff) && (blockLen !== 0 || check !== 0)) return;
        codeBuf = 0;
        codeSize = 0;
        const start = out.len;
        // pdf.js counts the whole declared block even when the input ends early.
        const buf = out.ensure(start + blockLen);
        out.len = start + blockLen;
        if (blockLen === 0) {
          if (input.pos >= input.end) eof = true;
        } else {
          const chunk = input.getBytes(blockLen);
          buf.set(chunk, start);
          if (chunk.length < blockLen) eof = true;
        }
        continue;
      }
      let litTable: HuffmanTable;
      let distTable: HuffmanTable;
      if (hdr === 1) {
        litTable = FIXED_LIT;
        distTable = FIXED_DIST;
      } else if (hdr === 2) {
        const numLit = getBits(5) + 257;
        const numDist = getBits(5) + 1;
        const numCodeLen = getBits(4) + 4;
        const codeLenLengths = new Uint8Array(CODE_LEN_ORDER.length);
        for (let i = 0; i < numCodeLen; ++i) codeLenLengths[CODE_LEN_ORDER[i]] = getBits(3);
        const codeLenTable = huffmanTable(codeLenLengths);
        const total = numLit + numDist;
        const lengths = new Uint8Array(total);
        let prev = 0;
        let i = 0;
        while (i < total) {
          const code = getCode(codeLenTable);
          let bits: number, offset: number, what: number;
          if (code === 16) {
            bits = 2;
            offset = 3;
            what = prev;
          } else if (code === 17) {
            bits = 3;
            offset = 3;
            what = prev = 0;
          } else if (code === 18) {
            bits = 7;
            offset = 11;
            what = prev = 0;
          } else {
            lengths[i++] = prev = code;
            continue;
          }
          let repeat = getBits(bits) + offset;
          while (repeat-- > 0) lengths[i++] = what; // writes past the end are dropped, as in pdf.js
        }
        litTable = huffmanTable(lengths.subarray(0, numLit));
        distTable = huffmanTable(lengths.subarray(numLit, total));
      } else {
        return; // unknown block type: pdf.js throws
      }
      for (;;) {
        let code = getCode(litTable);
        if (code < 256) {
          const buf = out.ensure(out.len + 1);
          buf[out.len++] = code;
          continue;
        }
        if (code === 256) break;
        code = LENGTH_DECODE[code - 257];
        let extra = code >> 16;
        if (extra > 0) extra = getBits(extra);
        const len = (code & 0xffff) + extra;
        code = DIST_DECODE[getCode(distTable)];
        extra = code >> 16;
        if (extra > 0) extra = getBits(extra);
        const dist = (code & 0xffff) + extra;
        let s = out.len;
        const buf = out.ensure(s + len);
        for (let k = 0; k < len; ++k, ++s) buf[s] = s - dist >= 0 ? buf[s - dist] : 0;
        out.len = s;
      }
    }
  } catch (e) {
    if (e instanceof DecodeLimit) throw e;
    // Bad encoding: pdf.js stops reading the stream here.
  }
}

// ---- LZW (pdf.js LZWStream) -----------------------------------------------------------------

export function decodeLzw(input: ByteInput, out: CappedOutput, earlyChange: number): void {
  const size = 4096;
  const values = new Uint8Array(size);
  const lengths = new Uint16Array(size).fill(1, 0, 256);
  const prevCodes = new Uint16Array(size);
  const seq = new Uint8Array(size);
  for (let i = 0; i < 256; ++i) values[i] = i;
  let nextCode = 258;
  let codeLength = 9;
  let prevCode = 0;
  let seqLen = 0;
  let cached = 0;
  let bitsCached = 0;
  let eof = false;
  const readBits = (n: number): number | null => {
    while (bitsCached < n) {
      const b = input.getByte();
      if (b === -1) {
        eof = true;
        return null;
      }
      cached = (cached << 8) | b;
      bitsCached += 8;
    }
    bitsCached -= n;
    return (cached >>> bitsCached) & ((1 << n) - 1);
  };
  while (!eof) {
    // pdf.js decodes up to 512 codes per block and checks eof between blocks.
    for (let t = 0; t < 512; t++) {
      const code = readBits(codeLength);
      const hasPrev = seqLen > 0;
      // pdf.js compares null < 256 (true): at end of input each remaining slot emits a 0 byte.
      if (code === null || code < 256) {
        seq[0] = code ?? 0;
        seqLen = 1;
      } else if (code >= 258) {
        if (code < nextCode) {
          seqLen = lengths[code];
          for (let j = seqLen - 1, q = code; j >= 0; j--) {
            seq[j] = values[q];
            q = prevCodes[q];
          }
        } else {
          seq[seqLen++] = seq[0];
        }
      } else if (code === 256) {
        codeLength = 9;
        nextCode = 258;
        seqLen = 0;
        continue;
      } else {
        return; // 257: end of data
      }
      if (hasPrev) {
        prevCodes[nextCode] = prevCode;
        lengths[nextCode] = lengths[prevCode] + 1;
        values[nextCode] = seq[0];
        nextCode++;
        const v = nextCode + earlyChange;
        codeLength = v & (v - 1) ? codeLength : Math.min(Math.log(v) / 0.6931471805599453 + 1, 12) | 0;
      }
      prevCode = code ?? 0;
      const start = out.len;
      const buf = out.ensure(start + seqLen);
      for (let n = 0; n < seqLen; n++) buf[start + n] = n < size ? seq[n] : 0;
      out.len = start + seqLen;
    }
  }
}

// ---- ASCII85, ASCIIHex, RunLength -----------------------------------------------------------

const isPdfJsWhiteSpace = (c: number) => c === 0x20 || c === 0x09 || c === 0x0d || c === 0x0a;

export function decodeAscii85(input: ByteInput, out: CappedOutput): void {
  const group = new Uint8Array(5);
  for (;;) {
    let c = input.getByte();
    while (isPdfJsWhiteSpace(c)) c = input.getByte();
    if (c === -1 || c === 126) return;
    const start = out.len;
    if (c === 122) {
      const buf = out.ensure(start + 4);
      buf.fill(0, start, start + 4);
      out.len = start + 4;
      continue;
    }
    group[0] = c;
    let i = 1;
    for (; i < 5; ++i) {
      c = input.getByte();
      while (isPdfJsWhiteSpace(c)) c = input.getByte();
      group[i] = c;
      if (c === -1 || c === 126) break;
    }
    const buf = out.ensure(start + i - 1);
    out.len = start + i - 1;
    const last = i < 5;
    if (last) group.fill(117, i, 5);
    let t = 0;
    for (let k = 0; k < 5; ++k) t = t * 85 + (group[k] - 33);
    for (let k = 3; k >= 0; --k) {
      if (start + k < out.len) buf[start + k] = t & 0xff;
      t >>= 8;
    }
    if (last) return;
  }
}

export function decodeAsciiHex(input: ByteInput, out: CappedOutput): void {
  let first = -1;
  for (;;) {
    const c = input.getByte();
    if (c === -1) return; // pdf.js drops a pending digit unless ">" ends the data
    if (c === 62) break;
    let d: number;
    if (c >= 48 && c <= 57) d = c & 15;
    else if ((c >= 65 && c <= 70) || (c >= 97 && c <= 102)) d = (c & 15) + 9;
    else continue;
    if (first < 0) first = d;
    else {
      const buf = out.ensure(out.len + 1);
      buf[out.len++] = (first << 4) | d;
      first = -1;
    }
  }
  if (first >= 0) {
    const buf = out.ensure(out.len + 1);
    buf[out.len++] = first << 4;
  }
}

export function decodeRunLength(input: ByteInput, out: CappedOutput): void {
  for (;;) {
    const hdr = input.getBytes(2);
    if (hdr.length < 2 || hdr[0] === 128) return;
    const n = hdr[0];
    const start = out.len;
    if (n < 128) {
      // pdf.js counts n + 1 bytes even when the input ends early.
      const buf = out.ensure(start + n + 1);
      buf[start] = hdr[1];
      if (n > 0) buf.set(input.getBytes(n), start + 1);
      out.len = start + n + 1;
    } else {
      const count = 257 - n;
      const buf = out.ensure(start + count);
      buf.fill(hdr[1], start, start + count);
      out.len = start + count;
    }
  }
}
