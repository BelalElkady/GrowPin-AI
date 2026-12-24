"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Locale } from "@/i18n/routing";
import { Link } from "@/i18n/navigation";
import { updateClientAction } from "@/lib/clients/actions";
import { clientInputSchema } from "@/lib/clients/schema";
import { clientTabHref } from "@/lib/clients/tabs";
import type { ErrorCode } from "@/lib/errors";
import { setupHref } from "@/lib/projects/setup";
import type { ActionProject } from "./project-actions";

// The inside of the edit window. Mounted when it opens, so it starts from what is saved.
export function EditProject({ agencyId, project, onDone }: { agencyId: string; project: ActionProject; onDone: () => void }) {
  const t = useTranslations("clients");
  const ta = useTranslations("projects.actions");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [name, setName] = useState(project.name);
  const [website, setWebsite] = useState(project.website ?? "");
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  function save(e: React.FormEvent) {
    e.preventDefault();
    const typed = website.trim();
    // "acme.com" is what people type; the address needs its scheme.
    const input = { name, website: typed && !/^[a-z][a-z0-9+.-]*:/i.test(typed) ? `https://${typed}` : typed };
    if (!clientInputSchema.safeParse(input).success) return setError("invalid_input");
    setError(null);
    startTransition(async () => {
      const res = await updateClientAction(locale, project.id, input);
      if (!res.ok) return setError(res.error);
      toast.success(t("saved"));
      onDone();
    });
  }

  return (
    <form onSubmit={save} className="contents" noValidate>
      <DialogHeader>
        <DialogTitle>{t("editTitle")}</DialogTitle>
        <DialogDescription>
          {ta("editMore")}{" "}
          <Link
            href={project.setupDone ? clientTabHref(agencyId, project.id, "profile") : setupHref(agencyId, project.id)}
            className="font-medium text-foreground underline underline-offset-4"
            data-testid="project-edit-more"
            onClick={onDone}
          >
            {project.setupDone ? ta("openProfile") : ta("openSetup")}
          </Link>
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-2">
        <Label htmlFor="editProjectName">{t("name")}</Label>
        <Input id="editProjectName" value={name} maxLength={160} dir="auto" required onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="editProjectWebsite">{t("website")}</Label>
        <Input id="editProjectWebsite" value={website} dir="ltr" inputMode="url" onChange={(e) => setWebsite(e.target.value)} />
        <p className="text-xs text-muted-foreground">{t("websiteHint")}</p>
      </div>
      {error && (
        <p role="alert" data-testid="project-edit-error" className="text-sm text-destructive">
          {te(error)}
        </p>
      )}
      <DialogFooter>
        <Button type="button" variant="outline" disabled={pending} onClick={onDone}>
          {tc("cancel")}
        </Button>
        <Button type="submit" disabled={pending} data-testid="project-edit-submit">
          {pending ? t("saving") : t("saveAll")}
        </Button>
      </DialogFooter>
    </form>
  );
}
