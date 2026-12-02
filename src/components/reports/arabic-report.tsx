"use client";

import { NextIntlClientProvider } from "next-intl";
import { ReportSections, type ReportSectionsProps } from "./report-sections";

// An Arabic report read while the app is in English: its headings, labels, charts and roadmap speak
// Arabic too, so the whole of it reads RTL. Only the messages the report uses are sent.
export function ArabicReport({ messages, ...props }: ReportSectionsProps & { messages: Record<string, unknown> }) {
  return (
    <NextIntlClientProvider locale="ar" messages={messages} timeZone="UTC">
      <ReportSections {...props} />
    </NextIntlClientProvider>
  );
}
