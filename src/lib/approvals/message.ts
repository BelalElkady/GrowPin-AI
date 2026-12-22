import { createTranslator } from "next-intl";
import ar from "../../../messages/ar.json";
import en from "../../../messages/en.json";
import type { Locale } from "@/i18n/routing";

// The link a client opens and the message that carries it.

// The language in the path is the link's own.
export function approvalUrl(siteUrl: string, language: string, token: string): string {
  return `${siteUrl.replace(/\/+$/, "")}/${language === "ar" ? "ar" : "en"}/a/${token}`;
}

// Opens WhatsApp with the text ready to send: to the phone, or to whoever is chosen there.
export function whatsappUrl(phone: string | null, text: string): string {
  return `https://wa.me/${(phone ?? "").replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;
}

// In the contact's language, whatever language the app is in, so it builds its own translator.
export function approvalMessage(language: Locale, values: { contact: string; agency: string; count: number; url: string }): string {
  return createTranslator({ locale: language, messages: language === "ar" ? ar : en, namespace: "approvals" })("message", values);
}
