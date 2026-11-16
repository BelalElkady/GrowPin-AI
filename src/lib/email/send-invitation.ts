import { Resend } from "resend";
import {
  type InvitationEmailInput,
  renderInvitationEmail,
} from "./invitation-template";

export async function sendInvitationEmail(
  input: { to: string } & InvitationEmailInput,
): Promise<{ sent: boolean }> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) return { sent: false };
  try {
    const { to, ...rest } = input;
    const { subject, html, text } = renderInvitationEmail(rest);
    const { error } = await new Resend(apiKey).emails.send({
      from,
      to,
      subject,
      html,
      text,
    });
    return { sent: !error };
  } catch {
    return { sent: false };
  }
}
