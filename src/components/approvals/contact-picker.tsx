"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { ContactForm } from "@/components/clients/contacts-panel";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { approvalOptionsAction } from "@/lib/approvals/actions";

type Options = NonNullable<Awaited<ReturnType<typeof approvalOptionsAction>>>;

// A client's contacts, read when a dialog opens. The one added last is chosen after adding.
export function useApprovalOptions(clientId: string) {
  const [options, setOptions] = useState<Options | "failed" | null>(null);
  const [contact, setContact] = useState("");
  const [adding, setAdding] = useState(false);
  const load = useCallback(
    async (choose: "first" | "last") => {
      const read = await approvalOptionsAction(clientId).catch(() => null);
      setOptions(read ?? "failed");
      setContact((choose === "first" ? read?.contacts[0] : read?.contacts.at(-1))?.id ?? "");
      setAdding(false);
    },
    [clientId],
  );
  useEffect(() => {
    // Reads the server once the dialog is open; the state is set when the answer arrives.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load("first");
  }, [load]);
  return { clientId, options, contact, setContact, adding, setAdding, load };
}

export type ApprovalOptions = ReturnType<typeof useApprovalOptions>;

// Shown instead of the rest of the dialog: while reading, after a failed read, and while a contact
// is being added, which comes first when there is none.
export function ContactGate({ options: o, children }: { options: ApprovalOptions; children: React.ReactNode }) {
  const t = useTranslations("approvals");
  const tc = useTranslations("common");
  if (o.options === null) return <p role="status">{tc("loading")}</p>;
  if (o.options === "failed")
    return (
      <div className="flex flex-col items-start gap-3">
        <p role="alert" className="text-destructive">
          {t("loadFailed")}
        </p>
        <Button type="button" size="sm" variant="outline" onClick={() => void o.load("first")}>
          {tc("retry")}
        </Button>
      </div>
    );
  const none = o.options.contacts.length === 0;
  if (none || o.adding)
    return (
      <div className="flex flex-col gap-3">
        {none && <p>{t("firstContact")}</p>}
        <ContactForm clientId={o.clientId} contact={null} onSaved={() => void o.load("last")} onCancel={none ? undefined : () => o.setAdding(false)} />
      </div>
    );
  return children;
}

export function ContactPicker({ options: o, label, disabled }: { options: ApprovalOptions; label: string; disabled: boolean }) {
  const t = useTranslations("approvals");
  if (o.options === null || o.options === "failed") return null;
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor="approvalContact">{label}</Label>
      <div className="flex flex-wrap gap-2">
        <NativeSelect
          id="approvalContact"
          className="w-auto flex-1"
          value={o.contact}
          disabled={disabled}
          onChange={(e) => o.setContact(e.target.value)}
        >
          {o.options.contacts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </NativeSelect>
        <Button type="button" variant="outline" className="h-10" disabled={disabled} onClick={() => o.setAdding(true)} data-testid="approval-add-contact">
          {t("addContact")}
        </Button>
      </div>
    </div>
  );
}
