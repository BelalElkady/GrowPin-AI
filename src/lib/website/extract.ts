import { HTMLElement, NodeType, parse, type Node } from "node-html-parser";

// The page is untrusted markup. Nothing here executes, fetches or interprets it: the parser only
// builds a tree, and the walks below are iterative so a deeply nested page cannot overflow the stack.

const DROPPED = new Set(["script", "style", "noscript", "svg", "iframe", "template"]);
const SKIPPED_EXTENSIONS = new Set([
  "pdf", "jpg", "jpeg", "png", "gif", "svg", "webp", "zip", "mp4", "mp3",
  "doc", "docx", "xls", "xlsx", "ppt", "pptx",
]);

// Visits nodes in document order; the visitor returns false to skip an element's subtree.
function walk(root: Node, visit: (node: Node) => boolean | void): void {
  const stack: Node[] = [root];
  while (stack.length > 0) {
    const node = stack.pop() as Node;
    if (visit(node) === false) continue;
    const kids = node.childNodes;
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
  }
}

const collapse = (s: string) => s.replace(/\s+/g, " ").trim();

export function htmlToText(html: string): { title: string; text: string } {
  const root = parse(html);
  const parts: string[] = [];
  let title = "";
  let titled = false;
  walk(root, (node) => {
    if (node.nodeType === NodeType.ELEMENT_NODE) {
      const tag = (node as HTMLElement).rawTagName?.toLowerCase();
      if (tag && DROPPED.has(tag)) return false;
      if (tag === "title" && !titled) {
        titled = true;
        title = collapse(node.text);
      }
      return;
    }
    if (node.nodeType === NodeType.TEXT_NODE) {
      parts.push(node.text);
    }
  });
  return { title, text: collapse(parts.join(" ")) };
}

function stripWww(host: string): string {
  return host.startsWith("www.") ? host.slice(4) : host;
}

export function sameSiteLinks(html: string, base: URL): URL[] {
  const root = parse(html);
  const site = stripWww(base.hostname.toLowerCase());
  const seen = new Set<string>();
  const out: URL[] = [];
  walk(root, (node) => {
    if (node.nodeType !== NodeType.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.rawTagName?.toLowerCase();
    if (tag && DROPPED.has(tag)) return false;
    if (tag !== "a") return;
    const href = el.getAttribute("href");
    if (!href) return;
    let url: URL;
    try {
      url = new URL(href.trim(), base);
    } catch {
      return;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return;
    if (stripWww(url.hostname.toLowerCase()) !== site) return;
    url.hash = "";
    const ext = /\.([a-z0-9]+)$/i.exec(url.pathname)?.[1]?.toLowerCase();
    if (ext && SKIPPED_EXTENSIONS.has(ext)) return;
    if (seen.has(url.href)) return;
    seen.add(url.href);
    out.push(url);
  });
  return out;
}
