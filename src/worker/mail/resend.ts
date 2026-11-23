import { Resend } from "resend";
import type { Mailer } from "../core/notify-email";

// Sends through Resend. True only when Resend accepted the message; never throws.
export function createResendMailer(o: { apiKey: string; from: string; siteUrl: string }): Mailer {
  const client = new Resend(o.apiKey);
  return {
    siteUrl: o.siteUrl,
    async send(m) {
      try {
        const { error } = await client.emails.send(
          { from: o.from, to: m.to, subject: m.subject, text: m.text, html: m.html },
          m.idempotencyKey ? { idempotencyKey: m.idempotencyKey } : undefined,
        );
        return !error;
      } catch {
        return false;
      }
    },
  };
}
