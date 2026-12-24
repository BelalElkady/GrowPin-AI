// The emails sent for notifications: a run event, or news about a client's posts (README rule 13
// does not apply: they hold only names, counts and a link into the app). The text of a run email is
// written here; the others share the bell's text in the message files. Values from the database are
// escaped before they reach the html.
import { createHash } from "node:crypto";
import { createTranslator } from "next-intl";
import ar from "../../../messages/ar.json";
import en from "../../../messages/en.json";
import { notificationHref, unreadyKey } from "@/lib/notifications/format";

export type EmailJob = {
  id: string;
  toEmail: string;
  locale: "en" | "ar";
  kind: string;
  /** Null when it is about posts. */
  runId: string | null;
  agencyId: string;
  clientName: string;
  typeNameEn: string;
  typeNameAr: string;
  runStatus: string;
  clientId: string | null;
  /** Who a link was sent to; empty without a link. */
  contactName: string;
  approved: number;
  changes: number;
  unanswered: number;
  waiting: number;
  /** How far the files of a link are; null without a link. */
  previewStatus: string | null;
  /** YYYY-MM of the earliest dated post it is about. */
  month: string | null;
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

// The same for the emails about posts, where any kind of line break becomes a space and marks that
// turn the direction of the text go too.
const oneLine = (s: string) =>
  [...s.replace(/[\s\p{Cc}\u202a-\u202e\u2066-\u2069]+/gu, " ").trim()].slice(0, 80).join("");

function layout(l: "en" | "ar", inner: string): string {
  return (
    `<!doctype html><html lang="${l}"${l === "ar" ? ' dir="rtl"' : ""}><body style="font-family:Arial,sans-serif;line-height:1.5;color:#111">` +
    `${inner}</body></html>`
  );
}

function paragraphs(subject: string, url: string, b: { open: string; link: string; footer: string }): string {
  return (
    `<p style="font-size:16px;font-weight:bold">${escapeHtml(subject)}</p>` +
    `<p>${escapeHtml(b.open)}</p>` +
    `<p><a href="${url.replace(/&/g, "&amp;").replace(/"/g, "%22")}">${escapeHtml(b.link)}</a></p>` +
    `<p style="font-size:12px;color:#666">${escapeHtml(b.footer)}</p>`
  );
}

// Kept by the mail provider so that a message is not delivered twice. An email about posts can say
// something else when it is tried again, and the provider refuses another message under a used key.
export function emailKey(job: EmailJob, m: BuiltEmail): string {
  const key = `run-email/${job.id}`;
  if (job.runId !== null) return key;
  return `${key}/${createHash("sha256").update(JSON.stringify([m.subject, m.text, m.html])).digest("hex").slice(0, 16)}`;
}

export function buildEmail(job: EmailJob, siteUrl: string): BuiltEmail {
  const l = job.locale === "ar" ? "ar" : "en";
  const url = `${siteUrl.replace(/\/+$/, "")}/${l}${notificationHref(job)}`;
  return job.runId === null ? buildWorkEmail(job, l, url) : buildRunEmail(job, l, url);
}

type WorkKind = keyof Omit<(typeof en)["notifications"]["email"], "link" | "projectLink">;

function buildWorkEmail(job: EmailJob, l: "en" | "ar", url: string): BuiltEmail {
  const t = createTranslator({ locale: l, messages: l === "ar" ? ar : en, namespace: "notifications" });
  const kind = unreadyKey(job) ?? (job.kind as WorkKind);
  const { approved, changes, unanswered, waiting } = job;
  // The bell's sentence, without its full stop.
  const subject = t(`kind.${kind}`, {
    client: oneLine(job.clientName),
    contact: oneLine(job.contactName),
    approved,
    changes,
    unanswered,
    waiting,
  }).replace(/\.$/, "");
  const b = { open: t(`email.${kind}.open`), link: t(kind.startsWith("system_") ? "email.projectLink" : "email.link"), footer: t(`email.${kind}.footer`) };
  const text = `${subject}\n\n${b.open}\n${url}\n\n${b.footer}\n`;
  // Some mail apps drop the attributes of <html>, so the direction is also set inside.
  const html = paragraphs(subject, url, b);
  return { subject, text, html: layout(l, l === "ar" ? `<div dir="rtl">${html}</div>` : html) };
}

function buildRunEmail(job: EmailJob, l: "en" | "ar", url: string): BuiltEmail {
  const type = l === "ar" ? job.typeNameAr : job.typeNameEn;
  const subject = fill(SUBJECT[l][job.kind] ?? SUBJECT[l].run_completed, type, job.clientName);
  const b = BODY[l];
  const text = `${subject}\n\n${b.open}\n${url}\n\n${b.footer}\n`;
  return { subject, text, html: layout(l, paragraphs(subject, url, b)) };
}
