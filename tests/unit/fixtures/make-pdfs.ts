// In-memory builders for hostile and ordinary PDFs (no files on disk).
import { createHash } from "node:crypto";
import zlib from "node:zlib";

const L = (s: string) => Buffer.from(s, "latin1");
export type Part = string | Buffer;

/** A classic PDF: objects 1..n in order, an xref table and a trailer. */
export function buildPdf(objs: Part[], trailerExtra = "", tail: Part = ""): Buffer {
  const parts: Buffer[] = [L("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")];
  let off = parts[0].length;
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    const head = L(`${i + 1} 0 obj\n`);
    const body = typeof o === "string" ? L(o) : o;
    const end = L("\nendobj\n");
    offsets.push(off);
    parts.push(head, body, end);
    off += head.length + body.length + end.length;
  });
  const extra = typeof tail === "string" ? L(tail) : tail;
  parts.push(extra);
  off += extra.length;
  let xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const o of offsets) xref += `${String(o).padStart(10, "0")} 00000 n \n`;
  xref += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R ${trailerExtra}>>\nstartxref\n${off}\n%%EOF\n`;
  parts.push(L(xref));
  return Buffer.concat(parts);
}

export const stream = (dict: string, data: Buffer) =>
  Buffer.concat([L(`<< ${dict} /Length ${data.length} >>\nstream\n`), data, L("\nendstream")]);

export const HELVETICA = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";

/** Catalog, page tree and one page whose content is object 4 and font /F1 object 5. */
export const onePage = (extraFonts = "") => [
  "<< /Type /Catalog /Pages 2 0 R >>",
  "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
  `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R ${extraFonts}>> >> >>`,
];

export const textContent = (text: string) => L(`BT /F1 12 Tf 10 10 Td (${text}) Tj ET`);

/** Pages with Flate-compressed content, one line of text each. */
export function pagesPdf(texts: string[]): Buffer {
  const n = texts.length;
  const kids = texts.map((_, i) => `${4 + i} 0 R`).join(" ");
  const objs: Part[] = ["<< /Type /Catalog /Pages 2 0 R >>", `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`, HELVETICA];
  texts.forEach((_, i) => {
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents ${4 + n + i} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
  });
  for (const t of texts) objs.push(stream("/Filter /FlateDecode", zlib.deflateSync(textContent(t))));
  return buildPdf(objs);
}

/** `count` pages that all share one small content stream (the page-count attack). */
export function sharedContentPages(count: number): Buffer {
  const kids: string[] = [];
  for (let i = 0; i < count; i++) kids.push(`${i + 5} 0 R`);
  const objs: Part[] = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${count} /MediaBox [0 0 200 200] /Resources << /Font << /F1 4 0 R >> >> >>`,
    stream("", textContent("hello")),
    HELVETICA,
  ];
  for (let i = 0; i < count; i++) objs.push("<< /Type /Page /Parent 2 0 R /Contents 3 0 R >>");
  return buildPdf(objs);
}

let block: Buffer | undefined;
/** A zlib stream inflating to `mib` MiB (spaces after a text line): one sync-flushed block repeated. */
export function flateBomb(mib: number): Buffer {
  const chunk = 32;
  block ??= zlib.deflateRawSync(Buffer.alloc(chunk << 20, 0x20), { level: 9, finishFlush: zlib.constants.Z_SYNC_FLUSH });
  const head = zlib.deflateRawSync(L("BT /F1 12 Tf 10 10 Td (hello) Tj ET\n"), { finishFlush: zlib.constants.Z_SYNC_FLUSH });
  const reps = Math.ceil(mib / chunk);
  return Buffer.concat([Buffer.from([0x78, 0xda]), head, ...Array<Buffer>(reps).fill(block), Buffer.from([0x03, 0x00])]);
}

export function ascii85(buf: Buffer): Buffer {
  let s = "";
  for (let i = 0; i < buf.length; i += 4) {
    const n = Math.min(4, buf.length - i);
    const c = Buffer.alloc(4);
    buf.copy(c, 0, i, i + n);
    let v = c.readUInt32BE(0);
    if (v === 0 && n === 4) {
      s += "z";
      continue;
    }
    const d: string[] = [];
    for (let k = 0; k < 5; k++) {
      d.unshift(String.fromCharCode((v % 85) + 33));
      v = Math.floor(v / 85);
    }
    s += d.slice(0, n + 1).join("");
  }
  return L(s + "~>");
}

/** LZW data (EarlyChange 1) building 4,093 dictionary entries, then repeating the longest `reps` times. */
export function lzwBomb(reps: number): Buffer {
  const bits: number[] = [];
  let codeLen = 9;
  let next = 258;
  const put = (code: number) => {
    for (let i = codeLen - 1; i >= 0; i--) bits.push((code >> i) & 1);
  };
  put(97);
  while (next < 4094) {
    put(next);
    next++;
    if (next + 1 >= 1 << codeLen && codeLen < 12) codeLen++;
  }
  for (let i = 0; i < reps; i++) put(4093);
  put(257);
  const out = Buffer.alloc(Math.ceil(bits.length / 8));
  for (let i = 0; i < bits.length; i++) if (bits[i]) out[i >> 3] |= 0x80 >> (i & 7);
  return out;
}

/** RunLength data: `n` runs of 128 spaces. */
export function runLengthBomb(n: number): Buffer {
  const b = Buffer.alloc(n * 2 + 1);
  for (let i = 0; i < n; i++) {
    b[2 * i] = 129;
    b[2 * i + 1] = 0x20;
  }
  b[n * 2] = 128;
  return b;
}

/** A one-page PDF whose content stream is `data` with the given dictionary entries. */
export const contentPdf = (dict: string, data: Buffer, trailerExtra = "") =>
  buildPdf([...onePage(), stream(dict, data), HELVETICA], trailerExtra);

// ---- RC4 (40-bit, revision 2) encryption with an empty user password ------------------------

const PAD = Buffer.from("28BF4E5E4E758A4164004E56FFFA01082E2E00B6D0683E802F0CA9FE6453697A", "hex");

function rc4(key: Buffer, data: Buffer): Buffer {
  const s = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 0, j = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 0xff;
    [s[i], s[j]] = [s[j], s[i]];
  }
  const out = Buffer.alloc(data.length);
  for (let k = 0, i = 0, j = 0; k < data.length; k++) {
    i = (i + 1) & 0xff;
    j = (j + s[i]) & 0xff;
    [s[i], s[j]] = [s[j], s[i]];
    out[k] = data[k] ^ s[(s[i] + s[j]) & 0xff];
  }
  return out;
}

const md5 = (...parts: Buffer[]) => createHash("md5").update(Buffer.concat(parts)).digest();

/** One page; the content stream (object 4) is `content` encrypted with RC4 under an empty user password. */
export function encryptedPdf(dict: string, content: Buffer): Buffer {
  const id = Buffer.alloc(16, 7);
  const o = Buffer.alloc(32, 9);
  const p = Buffer.alloc(4);
  p.writeInt32LE(-4);
  const key = md5(PAD, o, p, id).subarray(0, 5);
  const u = rc4(key, PAD);
  const objKey = md5(key, Buffer.from([4, 0, 0, 0, 0])).subarray(0, 10);
  const encrypt = `/Encrypt << /Filter /Standard /V 1 /R 2 /O <${o.toString("hex")}> /U <${u.toString("hex")}> /P -4 >> /ID [<${id.toString("hex")}> <${id.toString("hex")}>] `;
  return buildPdf([...onePage(), stream(dict, rc4(objKey, content)), HELVETICA], encrypt);
}
