import { decodeHTML, decodeHTMLAttribute } from "entities";

// The page is untrusted markup. This is a single-pass, linear tokenizer: no tree is built, nothing
// is executed or fetched, and no stack grows with nesting (dropped subtrees are tracked with one
// counter). A tree-building parser was measured to be superlinear on nested or unclosed tags,
// which let one hostile page freeze the process.

export const MAX_PAGE_TEXT_CHARS = 500_000;
export const MAX_TITLE_CHARS = 300;
export const MAX_URL_CHARS = 2048;
// A page is scanned for at most this many anchors, and keeps at most this many same-site links.
const MAX_ANCHORS = 20_000;
const MAX_LINKS = 2_000;

const DROPPED = new Set(["script", "style", "noscript", "svg", "iframe", "template"]);
// Their content is not markup: everything up to the matching end tag is skipped without tokenizing.
const RAW_TEXT = new Set(["script", "style", "iframe"]);
const SKIPPED_EXTENSIONS = new Set([
  "pdf", "jpg", "jpeg", "png", "gif", "svg", "webp", "zip", "mp4", "mp3",
  "doc", "docx", "xls", "xlsx", "ppt", "pptx",
]);
const END_TAG_SCAN = {
  script: /<\/script/gi,
  style: /<\/style/gi,
  iframe: /<\/iframe/gi,
  title: /<\/title/gi,
} as Record<string, RegExp>;

export type PageContent = { title: string; text: string; links: URL[] };

const isSpace = (c: number) => c === 32 || c === 9 || c === 10 || c === 13 || c === 12;
const isLetter = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122);

function stripWww(host: string): string {
  return host.startsWith("www.") ? host.slice(4) : host;
}

export function extractPage(html: string, base?: URL): PageContent {
  const n = html.length;
  const site = base ? stripWww(base.hostname.toLowerCase()) : null;

  // text accumulator (whitespace collapsed as it is added)
  const out: string[] = [];
  let outLen = 0;
  let full = false;
  let sep = false;
  const addText = (raw: string) => {
    if (full || raw === "") return;
    let s = raw.replace(/\s+/g, " ");
    if (s.charCodeAt(0) === 32) {
      sep = true;
      s = s.slice(1);
    }
    if (s === "") return;
    let trailing = false;
    if (s.charCodeAt(s.length - 1) === 32) {
      trailing = true;
      s = s.slice(0, -1);
    }
    if (sep && outLen > 0) {
      out.push(" ");
      outLen += 1;
    }
    if (outLen + s.length >= MAX_PAGE_TEXT_CHARS) {
      s = s.slice(0, MAX_PAGE_TEXT_CHARS - outLen);
      full = true;
    }
    out.push(s);
    outLen += s.length;
    sep = trailing;
  };

  let title = "";
  let titled = false;
  const links: URL[] = [];
  const seen = new Set<string>();
  let anchors = 0;

  const addLink = (href: string) => {
    if (!base || site === null) return;
    anchors += 1;
    if (links.length >= MAX_LINKS || anchors > MAX_ANCHORS) return;
    const trimmed = href.trim();
    if (trimmed === "" || trimmed.length > MAX_URL_CHARS) return;
    let url: URL;
    try {
      url = new URL(trimmed, base);
    } catch {
      return;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return;
    if (stripWww(url.hostname.toLowerCase()) !== site) return;
    url.hash = "";
    if (url.href.length > MAX_URL_CHARS) return;
    const ext = /\.([a-z0-9]+)$/i.exec(url.pathname)?.[1]?.toLowerCase();
    if (ext && SKIPPED_EXTENSIONS.has(ext)) return;
    if (seen.has(url.href)) return;
    seen.add(url.href);
    links.push(url);
  };

  // Dropped subtree: skipName is the element being skipped and skipDepth counts only nested
  // elements of the same name, so the state is two scalars however deeply the page nests.
  let skipName = "";
  let skipDepth = 0;

  let i = 0;
  while (i < n) {
    const lt = html.indexOf("<", i);
    if (lt === -1) {
      if (!skipDepth) addText(decodeHTML(html.slice(i)));
      break;
    }
    if (lt > i && !skipDepth) {
      const chunk = html.slice(i, lt);
      addText(chunk.includes("&") ? decodeHTML(chunk) : chunk);
    }
    i = lt;
    const c1 = i + 1 < n ? html.charCodeAt(i + 1) : 0;

    if (c1 === 33 /* ! */ || c1 === 63 /* ? */) {
      if (html.startsWith("<!--", i)) {
        const end = html.indexOf("-->", i + 4);
        i = end === -1 ? n : end + 3;
      } else {
        const end = html.indexOf(">", i + 2);
        i = end === -1 ? n : end + 1;
      }
      continue;
    }

    if (c1 === 47 /* / */) {
      if (i + 2 < n && isLetter(html.charCodeAt(i + 2))) {
        let j = i + 2;
        while (j < n) {
          const c = html.charCodeAt(j);
          if (isSpace(c) || c === 62 || c === 47) break;
          j++;
        }
        const name = html.slice(i + 2, j).toLowerCase();
        const end = html.indexOf(">", j);
        i = end === -1 ? n : end + 1;
        if (skipDepth) {
          if (name === skipName && --skipDepth === 0) {
            skipName = "";
            sep = true;
          }
        } else {
          sep = true;
        }
      } else {
        const end = html.indexOf(">", i + 2);
        i = end === -1 ? n : end + 1;
      }
      continue;
    }

    if (!isLetter(c1)) {
      // a literal "<" in text
      if (!skipDepth) addText("<");
      i += 1;
      continue;
    }

    // start tag: name, then attributes up to ">" (quote-aware)
    let j = i + 1;
    while (j < n) {
      const c = html.charCodeAt(j);
      if (isSpace(c) || c === 62 || c === 47) break;
      j++;
    }
    const name = html.slice(i + 1, j).toLowerCase();
    let href: string | null = null;
    let selfClosing = false;
    let closed = false;
    while (j < n) {
      const c = html.charCodeAt(j);
      if (isSpace(c)) {
        j++;
        continue;
      }
      if (c === 62) {
        j++;
        closed = true;
        break;
      }
      if (c === 47) {
        selfClosing = html.charCodeAt(j + 1) === 62;
        j++;
        continue;
      }
      const ns = j;
      while (j < n) {
        const d = html.charCodeAt(j);
        if (isSpace(d) || d === 62 || d === 61 || d === 47) break;
        j++;
      }
      if (j === ns) {
        j++; // a stray "=" or similar: step over it
        continue;
      }
      const attr = name === "a" && j - ns === 4 ? html.slice(ns, j).toLowerCase() : "";
      while (j < n && isSpace(html.charCodeAt(j))) j++;
      if (html.charCodeAt(j) !== 61) continue; // no value
      j++;
      while (j < n && isSpace(html.charCodeAt(j))) j++;
      const q = html.charCodeAt(j);
      let vs: number;
      let ve: number;
      if (q === 34 || q === 39) {
        vs = j + 1;
        const endQ = html.indexOf(q === 34 ? '"' : "'", vs);
        if (endQ === -1) {
          j = n; // unterminated quote swallows the rest of the document
          ve = n;
        } else {
          ve = endQ;
          j = endQ + 1;
        }
      } else {
        vs = j;
        while (j < n) {
          const d = html.charCodeAt(j);
          if (isSpace(d) || d === 62) break;
          j++;
        }
        ve = j;
      }
      if (attr === "href" && href === null && ve - vs <= MAX_URL_CHARS * 2) {
        href = html.slice(vs, ve);
      }
    }
    i = closed ? j : n;

    if (skipDepth) {
      if (name === skipName && !selfClosing) skipDepth++;
      if (!closed) break;
      continue;
    }
    sep = true;

    if (DROPPED.has(name)) {
      if (selfClosing) continue;
      skipName = name;
      skipDepth = 1;
      if (RAW_TEXT.has(name)) {
        const re = END_TAG_SCAN[name];
        re.lastIndex = i;
        const m = re.exec(html);
        i = m ? m.index : n;
      }
      continue;
    }

    if (name === "title" && !titled && !selfClosing) {
      titled = true;
      const re = END_TAG_SCAN.title;
      re.lastIndex = i;
      const m = re.exec(html);
      const end = m ? m.index : n;
      const raw = html.slice(i, Math.min(end, i + MAX_PAGE_TEXT_CHARS));
      const decoded = raw.includes("&") ? decodeHTML(raw) : raw;
      title = decoded.replace(/\s+/g, " ").trim().slice(0, MAX_TITLE_CHARS);
      addText(decoded);
      i = end;
      continue;
    }

    if (name === "a" && href !== null) {
      addLink(href.includes("&") ? decodeHTMLAttribute(href) : href);
    }
  }

  return { title, text: out.join(""), links };
}

export function htmlToText(html: string): { title: string; text: string } {
  const { title, text } = extractPage(html);
  return { title, text };
}

export function sameSiteLinks(html: string, base: URL): URL[] {
  return extractPage(html, base).links;
}
