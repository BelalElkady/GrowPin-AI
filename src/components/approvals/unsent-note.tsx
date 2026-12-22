"use client";

import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { textDirection } from "@/lib/i18n/direction";

// At least 44 px high, for a thumb.
export const tapClass = "h-auto min-h-12 min-w-0 px-3 py-2 text-base leading-tight whitespace-normal";

// What the client typed and could not send from this page: theirs to copy and send some other way.
// `title` names the post when the post itself is not there to show it.
export function UnsentNote({ text, title }: { text: string; title?: string }) {
  const t = useTranslations("approvals.page");
  const box = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // No clipboard access: select it so it can be copied by hand.
      box.current?.select();
    }
  }
  return (
    <div className="flex flex-col gap-2 border-t pt-2 text-sm">
      {title && (
        <p dir={textDirection(title)} className="align-page font-semibold wrap-anywhere">
          {title}
        </p>
      )}
      <p className="font-medium">{t("unsentNote")}</p>
      <textarea
        ref={box}
        readOnly
        rows={3}
        dir={textDirection(text)}
        value={text}
        aria-label={t("unsentNote")}
        className="w-full rounded-xl border border-input bg-background px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
        data-testid="approval-unsent-note"
      />
      <Button type="button" variant="outline" className={`${tapClass} self-start`} onClick={() => void copy()} data-testid="approval-unsent-copy">
        <span aria-live="polite">{t(copied ? "noteCopied" : "copyNote")}</span>
      </Button>
    </div>
  );
}
