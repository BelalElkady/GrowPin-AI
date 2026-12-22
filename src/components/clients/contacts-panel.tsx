"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Locale } from "@/i18n/routing";
import { deleteContactAction, saveContactAction, setInternalReviewAction } from "@/lib/contacts/actions";
import type { Contact } from "@/lib/contacts/queries";
import { type ContactInput, type ContactLanguage, contactSchema } from "@/lib/contacts/schema";
import type { ErrorCode } from "@/lib/errors";
import { textDirection } from "@/lib/i18n/direction";

// The people at the client who receive posts for approval. Editors add, change and delete them;
// managers also decide whether posts need an internal review before they are sent.
export function ContactsPanel({
  clientId,
  contacts,
  canEdit,
  canSetReview,
  internalReview,
}: {
  clientId: string;
  contacts: Contact[];
  canEdit: boolean;
  canSetReview: boolean;
  internalReview: boolean;
}) {
  const t = useTranslations("contacts");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  // "new" while adding, the contact while editing, null when the form is closed.
  const [editing, setEditing] = useState<Contact | "new" | null>(null);
  const [deleting, setDeleting] = useState<Contact | null>(null);
  const [review, setReview] = useState(internalReview);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  function toggleReview(on: boolean) {
    setError(null);
    setReview(on);
    startTransition(async () => {
      const res = await setInternalReviewAction(locale, clientId, on);
      if (!res.ok) {
        setReview(!on);
        setError(res.error);
      }
    });
  }

  function remove() {
    if (!deleting) return;
    const id = deleting.id;
    setDeleting(null);
    setError(null);
    startTransition(async () => {
      const res = await deleteContactAction(locale, id);
      if (!res.ok) setError(res.error);
    });
  }

  return (
    <div className="flex flex-col gap-8">
      {canSetReview && (
        <section className="flex flex-col gap-2">
          <Label className="flex items-center gap-3">
            <Checkbox
              checked={review}
              disabled={pending}
              onCheckedChange={(v) => toggleReview(v === true)}
              data-testid="internal-review"
            />
            {t("internalReview")}
          </Label>
          <p className="text-sm text-muted-foreground">{t("internalReviewHint")}</p>
        </section>
      )}

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{t("title")}</h2>
          {canEdit && (
            <Button type="button" size="sm" data-testid="contact-add" onClick={() => setEditing("new")}>
              {t("add")}
            </Button>
          )}
        </div>
        {error && (
          <p role="alert" className="text-sm text-destructive" data-testid="contacts-error">
            {te(error)}
          </p>
        )}
        {contacts.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="contacts-empty">
            {t("empty")}
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {contacts.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-3 rounded-xl border p-3 text-sm" data-testid="contact-item">
                <bdi className="font-semibold">{c.name}</bdi>
                {c.role && <bdi className="text-muted-foreground">{c.role}</bdi>}
                <Badge variant="outline">{tc(c.language === "ar" ? "arabic" : "english")}</Badge>
                {c.email && (
                  <bdi dir="ltr" data-testid="contact-email">
                    {c.email}
                  </bdi>
                )}
                {c.phone && (
                  <bdi dir="ltr" data-testid="contact-phone">
                    {c.phone}
                  </bdi>
                )}
                {canEdit && (
                  <span className="ms-auto flex items-center gap-2">
                    <Button type="button" size="sm" variant="outline" disabled={pending} data-testid="contact-edit" onClick={() => setEditing(c)}>
                      {t("edit")}
                    </Button>
                    <Button type="button" size="sm" variant="outline" disabled={pending} data-testid="contact-delete" onClick={() => setDeleting(c)}>
                      {t("delete")}
                    </Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing === "new" ? t("add") : t("editTitle")}</DialogTitle>
            <DialogDescription>{t("formHint")}</DialogDescription>
          </DialogHeader>
          {/* Mounted only while open, so it always starts from the contact being edited. */}
          {editing !== null && (
            <ContactForm clientId={clientId} contact={editing === "new" ? null : editing} onSaved={() => setEditing(null)} />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("delete")}</DialogTitle>
            <DialogDescription>
              {t.rich("deleteConfirm", { name: deleting?.name ?? "", bdi: (chunks) => <bdi>{chunks}</bdi> })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                {tc("cancel")}
              </Button>
            </DialogClose>
            <Button type="button" variant="destructive" disabled={pending} data-testid="contact-delete-confirm" onClick={remove}>
              {t("delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Inside a dialog. Cancel closes that dialog, unless the caller says where to go back to.
export function ContactForm({
  clientId,
  contact,
  onSaved,
  onCancel,
}: {
  clientId: string;
  contact: Contact | null;
  onSaved: () => void;
  onCancel?: () => void;
}) {
  const t = useTranslations("contacts");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const [values, setValues] = useState<ContactInput>({
    name: contact?.name ?? "",
    role: contact?.role ?? "",
    language: contact?.language ?? locale,
    email: contact?.email ?? "",
    phone: contact?.phone ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const set = (key: keyof ContactInput) => (e: React.ChangeEvent<HTMLInputElement>) => setValues({ ...values, [key]: e.target.value });

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const parsed = contactSchema.safeParse(values);
    if (!parsed.success) {
      setError(parsed.error.issues[0].path[0] === "phone" ? t("phoneCountryCode") : te("invalid_input"));
      return;
    }
    startTransition(async () => {
      const res = await saveContactAction(locale, clientId, contact?.id ?? null, values);
      if (res.ok) onSaved();
      else setError(te(res.error));
    });
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4" data-testid="contact-form">
      <div className="flex flex-col gap-2">
        <Label htmlFor="contactName">{t("name")}</Label>
        <Input id="contactName" dir={textDirection(values.name)} value={values.name} onChange={set("name")} maxLength={120} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="contactRole">{t("role")}</Label>
        <Input id="contactRole" dir={textDirection(values.role)} value={values.role} onChange={set("role")} maxLength={120} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="contactLanguage">{t("language")}</Label>
        <select
          id="contactLanguage"
          className="h-10 rounded-xl border border-input bg-popover px-3 text-sm"
          value={values.language}
          onChange={(e) => setValues({ ...values, language: e.target.value as ContactLanguage })}
        >
          <option value="ar">{tc("arabic")}</option>
          <option value="en">{tc("english")}</option>
        </select>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="contactEmail">{t("email")}</Label>
        <Input id="contactEmail" type="email" dir="ltr" value={values.email} onChange={set("email")} maxLength={254} autoComplete="off" />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="contactPhone">{t("phone")}</Label>
        <Input id="contactPhone" type="tel" dir="ltr" value={values.phone} onChange={set("phone")} placeholder="+20" autoComplete="off" />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive" data-testid="contact-error">
          {error}
        </p>
      )}
      <DialogFooter>
        {onCancel ? (
          <Button type="button" variant="outline" onClick={onCancel}>
            {tc("cancel")}
          </Button>
        ) : (
          <DialogClose asChild>
            <Button type="button" variant="outline">
              {tc("cancel")}
            </Button>
          </DialogClose>
        )}
        <Button type="submit" disabled={pending} data-testid="contact-save">
          {tc("save")}
        </Button>
      </DialogFooter>
    </form>
  );
}
