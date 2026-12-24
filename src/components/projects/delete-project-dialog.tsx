"use client";

import { TriangleAlertIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { projectContentsAction } from "@/lib/clients/actions";
import { COUNTED, type ProjectContents, sameProjectName } from "@/lib/clients/delete";
import type { ErrorCode } from "@/lib/errors";
import type { ActionProject } from "./project-actions";

const bdi = (chunks: React.ReactNode) => <bdi>{chunks}</bdi>;

// The inside of the delete window. Mounted when it opens, so the counts are fresh and nothing typed
// earlier is still there. Its button works only once the counts are shown, the box is ticked and the
// project's name is typed; the database checks the name and running work again.
export function DeleteProject({
  project,
  pending,
  error,
  cancelRef,
  onCancel,
  onDelete,
}: {
  project: ActionProject;
  pending: boolean;
  error: ErrorCode | null;
  cancelRef: React.RefObject<HTMLButtonElement | null>;
  onCancel: () => void;
  onDelete: (typedName: string) => void;
}) {
  const t = useTranslations("projects.actions");
  const tc = useTranslations("common");
  const te = useTranslations("errors");
  const [contents, setContents] = useState<ProjectContents | null>(null);
  const [failed, setFailed] = useState<ErrorCode | null>(null);
  const [understood, setUnderstood] = useState(false);
  const [typed, setTyped] = useState("");

  useEffect(() => {
    let gone = false;
    projectContentsAction(project.id)
      .then((res) => {
        if (gone) return;
        if (res.ok) setContents(res.data);
        else setFailed(res.error);
      })
      .catch(() => {
        if (!gone) setFailed("unknown");
      });
    return () => {
      gone = true;
    };
  }, [project.id]);

  const busy = contents?.busy === true;
  const ready = contents !== null && !busy && understood && sameProjectName(typed, project.name);
  const held = contents ? COUNTED.filter((k) => contents[k] > 0) : [];
  const shownError = error ?? failed;

  return (
    <form
      className="contents"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !pending) onDelete(typed);
      }}
    >
      <DialogHeader>
        <DialogTitle>{t.rich("deleteTitle", { name: project.name, bdi })}</DialogTitle>
        <DialogDescription>{t("deleteBody")}</DialogDescription>
      </DialogHeader>

      {!contents && !failed && (
        <p role="status" className="text-sm text-muted-foreground">
          {tc("loading")}
        </p>
      )}
      {busy && (
        <p role="alert" data-testid="project-delete-busy" className="rounded-xl bg-warning/12 p-3 text-sm text-warning ring-1 ring-warning/35 ring-inset">
          {te("project_busy")}
        </p>
      )}
      {contents && !busy && (
        <>
          <div className="flex flex-col gap-2 rounded-xl bg-destructive/10 p-3 text-sm" data-testid="project-delete-contents">
            <p className="flex items-center gap-2 font-semibold text-destructive">
              <TriangleAlertIcon aria-hidden className="size-4 shrink-0" />
              {t("lost")}
            </p>
            <ul className="list-disc ps-5">
              {held.map((k) => (
                <li key={k}>{t(`count.${k}`, { count: contents[k] })}</li>
              ))}
              <li>{t("lostProfile")}</li>
            </ul>
            <p className="text-muted-foreground">{t("linksStop")}</p>
          </div>
          <div className="flex items-start gap-3">
            <Checkbox
              id="deleteUnderstood"
              data-testid="project-delete-understood"
              checked={understood}
              disabled={pending}
              onCheckedChange={(v) => setUnderstood(v === true)}
            />
            <label htmlFor="deleteUnderstood" className="text-sm">
              {t("understood")}
            </label>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="deleteProjectName" className="block leading-normal">
              {t.rich("typeName", { name: project.name, bdi: (c) => <bdi className="font-bold break-words">{c}</bdi> })}
            </Label>
            <Input
              id="deleteProjectName"
              value={typed}
              dir="auto"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              disabled={pending}
              onChange={(e) => setTyped(e.target.value)}
            />
          </div>
        </>
      )}
      {shownError && !(busy && shownError === "project_busy") && (
        <p role="alert" data-testid="project-delete-error" className="text-sm text-destructive">
          {te(shownError)}
        </p>
      )}
      <DialogFooter>
        <Button ref={cancelRef} type="button" variant="outline" disabled={pending} data-testid="project-delete-cancel" onClick={onCancel}>
          {tc("cancel")}
        </Button>
        <Button type="submit" variant="destructive" disabled={!ready || pending} data-testid="project-delete-submit">
          {pending ? t("deleting") : t("deleteForever")}
        </Button>
      </DialogFooter>
    </form>
  );
}
