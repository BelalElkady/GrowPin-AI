// The email sent for a run event (README rule 13 does not apply: it holds only names and a link).
// All text is written here; values from the database are escaped before they reach the html.

export type EmailJob = {
  id: string;
  toEmail: string;
  locale: "en" | "ar";
  kind: string;
  runId: string;
  agencyId: string;
  clientName: string;
  typeNameEn: string;
  typeNameAr: string;
  runStatus: string;
};

export type BuiltEmail = { subject: string; text: string; html: string };
export type Mailer = {
  siteUrl: string;
  send: (m: { to: string; subject: string; text: string; html: string; idempotencyKey?: string }) => Promise<boolean>;
};

const SUBJECT: Record<"en" | "ar", Record<string, string>> = {
  en: {
    run_waiting: "Your input is needed: {type} for {client}",
    run_completed: "{type} for {client} is ready",
    run_needs_revision: "{type} for {client} needs revision",
    run_blocked: "{type} for {client} is blocked",
    run_failed: "{type} for {client} failed",
    run_cancelled: "{type} for {client} was cancelled",
  },
  ar: {
    run_waiting: "نحتاج إلى ردك: {type} لـ {client}",
    run_completed: "{type} لـ {client} جاهز",
    run_needs_revision: "{type} لـ {client} يحتاج إلى مراجعة",
    run_blocked: "{type} لـ {client} متوقف",
    run_failed: "فشل {type} لـ {client}",
    run_cancelled: "أُلغي {type} لـ {client}",
  },
};
const BODY: Record<"en" | "ar", { open: string; link: string; footer: string }> = {
  en: { open: "Open the run to see the details.", link: "Open the run", footer: "You get this email because you started this run in GrowPin." },
  ar: { open: "افتح عملية التشغيل لرؤية التفاصيل.", link: "افتح عملية التشغيل", footer: "وصلتك هذه الرسالة لأنك بدأت عملية التشغيل هذه في GrowPin." },
};

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
// A name from the database goes into a subject: drop control characters (no added headers) and cap the length.
const plain = (s: string) => [...s].filter((c) => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127).join("").trim().slice(0, 80);
const fill = (tpl: string, type: string, client: string) => tpl.replace("{type}", plain(type)).replace("{client}", plain(client));

export function buildRunEmail(job: EmailJob, siteUrl: string): BuiltEmail {
  const l = job.locale === "ar" ? "ar" : "en";
  const type = l === "ar" ? job.typeNameAr : job.typeNameEn;
  const subject = fill(SUBJECT[l][job.kind] ?? SUBJECT[l].run_completed, type, job.clientName);
  const url = `${siteUrl.replace(/\/+$/, "")}/${l}/app/${job.agencyId}/runs/${job.runId}`;
  const b = BODY[l];
  const text = `${subject}\n\n${b.open}\n${url}\n\n${b.footer}\n`;
  const html =
    `<!doctype html><html lang="${l}"${l === "ar" ? ' dir="rtl"' : ""}><body style="font-family:Arial,sans-serif;line-height:1.5;color:#111">` +
    `<p style="font-size:16px;font-weight:bold">${escapeHtml(subject)}</p>` +
    `<p>${escapeHtml(b.open)}</p>` +
    `<p><a href="${url.replace(/"/g, "%22")}">${escapeHtml(b.link)}</a></p>` +
    `<p style="font-size:12px;color:#666">${escapeHtml(b.footer)}</p></body></html>`;
  return { subject, text, html };
}
