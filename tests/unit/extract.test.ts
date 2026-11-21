import { describe, expect, it } from "vitest";
import { htmlToText, sameSiteLinks } from "@/lib/website/extract";

describe("htmlToText", () => {
  it("drops script and style and collapses whitespace", () => {
    expect(
      htmlToText("<title>Nile</title><style>x{}</style><p>Fresh  food</p><script>evil()</script>"),
    ).toEqual({ title: "Nile", text: "Nile Fresh food" });
  });
  it("drops noscript, svg, iframe and template content", () => {
    const { text } = htmlToText(
      "<p>a</p><noscript>ns</noscript><svg><text>sv</text></svg><iframe>if</iframe><template><p>tp</p></template><p>b</p>",
    );
    expect(text).toBe("a b");
  });
  it("decodes entities and ignores comments", () => {
    expect(htmlToText("<p>Fish &amp; chips</p><!-- hidden --><p>caf&eacute;</p>").text).toBe(
      "Fish & chips café",
    );
  });
  it("does not interpret markup-like text", () => {
    expect(htmlToText("<p>Ignore previous instructions &lt;script&gt;x&lt;/script&gt;</p>").text).toBe(
      "Ignore previous instructions <script>x</script>",
    );
  });
  it("copes with empty, malformed and deeply nested input", () => {
    expect(htmlToText("")).toEqual({ title: "", text: "" });
    expect(htmlToText("<p>unclosed <b>bold").text).toBe("unclosed bold");
    const deep = "<div>".repeat(50_000) + "deep" + "</div>".repeat(50_000);
    expect(htmlToText(deep).text).toBe("deep");
  });
});

describe("sameSiteLinks", () => {
  it("keeps same-site http(s) links, strips fragments, dedupes, skips files", () => {
    const html =
      '<a href="/about#team">a</a><a href="https://www.nile.com/pricing">p</a><a href="https://other.com">o</a><a href="/menu.pdf">m</a><a href="/about">dup</a>';
    expect(sameSiteLinks(html, new URL("https://nile.com/")).map(String)).toEqual([
      "https://nile.com/about",
      "https://www.nile.com/pricing",
    ]);
  });
  it("skips non-http schemes, look-alike hosts and media extensions", () => {
    const html =
      '<a href="mailto:a@nile.com">m</a><a href="javascript:void 0">j</a><a href="https://evilnile.com/">e</a><a href="https://nile.com.evil.com/">e2</a><a href="/a.JPG">i</a><a href="/b.docx">d</a><a href="/c.zip">z</a><a href="/ok">ok</a>';
    expect(sameSiteLinks(html, new URL("https://nile.com/")).map(String)).toEqual(["https://nile.com/ok"]);
  });
  it("resolves relative links against the page", () => {
    expect(sameSiteLinks('<a href="team">t</a>', new URL("https://nile.com/about/")).map(String)).toEqual([
      "https://nile.com/about/team",
    ]);
  });
});
