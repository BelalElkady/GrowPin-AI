"use client";

import { EllipsisIcon, PencilIcon, Trash2Icon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useRouter } from "@/i18n/navigation";
import { deleteProjectAction } from "@/lib/clients/actions";
import type { ErrorCode } from "@/lib/errors";
import { DeleteProject } from "./delete-project-dialog";
import { EditProject } from "./edit-project-dialog";

export type ActionProject = { id: string; name: string; website: string | null; setupDone: boolean };

// The "more" menu of one project, on its row in the list and on its page. The caller shows it only
// to people who may edit; deleting is for owners and admins.
export function ProjectActions({
  agencyId,
  project,
  canDelete,
  place,
}: {
  agencyId: string;
  project: ActionProject;
  canDelete: boolean;
  place: "list" | "page";
}) {
  const t = useTranslations("projects.actions");
  const router = useRouter();
  const [open, setOpen] = useState<"edit" | "delete" | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  function show(next: "edit" | "delete" | null) {
    // A deletion that has started is not something to walk away from: wait for its answer.
    if (pending) return;
    setError(null);
    setOpen(next);
  }

  function remove(typedName: string) {
    setError(null);
    startTransition(async () => {
      let res;
      try {
        res = await deleteProjectAction(project.id, typedName);
      } catch {
        return setError("unknown");
      }
      if (!res.ok) return setError(res.error);
      toast.success(t("deleted"));
      setOpen(null);
      if (place === "page") router.replace(`/app/${agencyId}/projects`);
      router.refresh();
    });
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            ref={triggerRef}
            type="button"
            variant={place === "page" ? "outline" : "ghost"}
            size="icon"
            aria-label={t("menu", { name: project.name })}
            data-testid={`project-menu-${project.id}`}
          >
            <EllipsisIcon aria-hidden />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-auto min-w-44">
          <DropdownMenuItem data-testid="project-edit" onSelect={() => show("edit")}>
            <PencilIcon aria-hidden />
            {t("edit")}
          </DropdownMenuItem>
          {canDelete && (
            <DropdownMenuItem variant="destructive" data-testid="project-delete" onSelect={() => show("delete")}>
              <Trash2Icon aria-hidden />
              {t("delete")}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={open !== null} onOpenChange={(next) => !next && show(null)}>
        <DialogContent
          data-testid={open === "delete" ? "project-delete-dialog" : "project-edit-dialog"}
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md"
          onOpenAutoFocus={(e) => {
            if (open !== "delete") return;
            // The safe choice first.
            e.preventDefault();
            cancelRef.current?.focus();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            triggerRef.current?.focus();
          }}
        >
          {open === "edit" && <EditProject agencyId={agencyId} project={project} onDone={() => show(null)} />}
          {open === "delete" && (
            <DeleteProject project={project} pending={pending} error={error} cancelRef={cancelRef} onCancel={() => show(null)} onDelete={remove} />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
