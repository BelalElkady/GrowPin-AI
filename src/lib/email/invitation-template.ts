import { createTranslator } from "next-intl";
import ar from "../../../messages/ar.json";
import en from "../../../messages/en.json";
import type { Locale } from "@/i18n/routing";
import { getDirection } from "@/lib/i18n/direction";

const MESSAGES = { en, ar } as const;

export type InvitationEmailInput = {
  agencyName: string;
  inviterName: string;
  role: "admin" | "strategist" | "viewer";
  link: string;
  locale: Locale;
};

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Runs outside a React tree (server actions), so it builds its own translator.
export function renderInvitationEmail(input: InvitationEmailInput): {
  subject: string;
  html: string;
  text: string;
} {
  const { locale, link } = input;
  const t = createTranslator({
    locale,
    messages: MESSAGES[locale],
    namespace: "team.inviteEmail",
  });
  const roleLabel = createTranslator({
    locale,
    messages: MESSAGES[locale],
    namespace: "team.roles",
  })(input.role);
  const inviter = input.inviterName.trim() || "GrowPin";
  const values = { inviter, agency: input.agencyName, role: roleLabel };
  const subject = t("subject", values);
  // Names are usually Latin inside Arabic text: isolate them with <bdi> in the
  // HTML (values escaped first), and keep them plain in the text part.
  const bodyHtml = t.markup("body", {
    inviter: esc(inviter),
    agency: esc(input.agencyName),
    role: esc(roleLabel),
    bdi: (chunks) => `<bdi>${chunks}</bdi>`,
  });
  const body = t.markup("body", { ...values, bdi: (chunks) => chunks });
  const dir = getDirection(locale);
  const safeLink = esc(link);

  const html = `<!doctype html>
<html lang="${locale}" dir="${dir}">
<body style="margin:0;padding:24px;background:#f6f7f9;font-family:Arial,Helvetica,sans-serif;color:#111827;">
<div dir="${dir}" style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px;">
<h1 style="font-size:20px;margin:0 0 16px;">${esc(t("heading"))}</h1>
<p style="font-size:15px;line-height:1.6;margin:0 0 24px;">${bodyHtml}</p>
<p style="margin:0 0 24px;"><a href="${safeLink}" style="display:inline-block;background:#111827;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:8px;font-size:15px;">${esc(t("cta"))}</a></p>
<p style="font-size:13px;color:#6b7280;margin:0 0 8px;">${esc(t("linkFallback"))}</p>
<p style="font-size:13px;margin:0 0 24px;word-break:break-all;"><a href="${safeLink}">${safeLink}</a></p>
<p style="font-size:13px;color:#6b7280;margin:0;">${esc(t("ignore"))}</p>
</div>
</body>
</html>`;

  const text = [
    t("heading"),
    "",
    body,
    "",
    `${t("cta")}: ${link}`,
    "",
    t("ignore"),
  ].join("\n");

  return { subject, html, text };
}
