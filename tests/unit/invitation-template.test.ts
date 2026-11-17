import { describe, expect, it } from "vitest";
import { renderInvitationEmail } from "@/lib/email/invitation-template";

const base = {
  agencyName: "Nile Digital",
  inviterName: "Sara",
  role: "strategist" as const,
  link: "http://x/en/invite/t",
};

describe("renderInvitationEmail", () => {
  it("renders English with link, agency name and subject", () => {
    const en = renderInvitationEmail({ ...base, locale: "en" });
    expect(en.html).toContain("http://x/en/invite/t");
    expect(en.text).toContain("Nile Digital");
    expect(en.text).toContain("http://x/en/invite/t");
    expect(en.subject).toContain("Nile Digital");
    expect(en.html).not.toContain('dir="rtl"');
  });

  it("renders Arabic with rtl direction", () => {
    const ar = renderInvitationEmail({
      ...base,
      locale: "ar",
      link: "http://x/ar/invite/t",
    });
    expect(ar.html).toContain('dir="rtl"');
    expect(ar.html).toContain("http://x/ar/invite/t");
    expect(ar.subject).toContain("Nile Digital");
  });

  it("escapes user-controlled values in html", () => {
    const r = renderInvitationEmail({
      ...base,
      agencyName: '<script>alert("x")</script>',
      inviterName: "<b>Eve</b>",
      locale: "en",
    });
    expect(r.html).not.toContain("<script>");
    expect(r.html).not.toContain("<b>Eve</b>");
    expect(r.html).toContain("&lt;script&gt;");
    expect(r.html).toContain("<bdi>&lt;b&gt;Eve&lt;/b&gt;</bdi>");
    expect(r.html).toContain(
      "<bdi>&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;</bdi>",
    );
  });

  it("isolates interpolated names with bdi in both languages", () => {
    for (const locale of ["en", "ar"] as const) {
      const r = renderInvitationEmail({ ...base, locale });
      expect(r.html).toContain("<bdi>Nile Digital</bdi>");
      expect(r.html).toContain("<bdi>Sara</bdi>");
      // plain-text part and subject carry no markup
      expect(r.text).not.toContain("<bdi>");
      expect(r.subject).not.toContain("<bdi>");
      expect(r.text).toContain("Nile Digital");
    }
  });
});
