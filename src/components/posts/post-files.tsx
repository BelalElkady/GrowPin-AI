"use client";

import { FileText, Link2 } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { storageErrorCode } from "@/components/knowledge/upload-button";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import type { ActionResult } from "@/lib/errors";
import { formatSize } from "@/lib/files/format-size";
import { isQuickTime, SNIFF_BYTES, type SniffedFile, sniffWorkFile, WORK_FILE_MAX_BYTES, WORK_FILES_PER_POST } from "@/lib/files/sniff";
import { textDirection } from "@/lib/i18n/direction";
import { keepAddresses } from "@/lib/posts/file-addresses";
import { addWorkLinkAction, registerWorkFileAction, removeWorkFileAction } from "@/lib/posts/file-actions";
import type { PostFile } from "@/lib/posts/files";
import type { PostDetail } from "@/lib/posts/queries";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

// A change waiting for a yes: every removal, and anything on an approved post.
type Asking = { title: "add" | "remove"; name: string; run: () => void };

function Preview({ file }: { file: PostFile }) {
  const t = useTranslations("content.files");
  const box = "flex aspect-square w-full items-center justify-center overflow-hidden rounded-lg bg-muted/50";
  if (file.kind === "file" && file.url && file.mime.startsWith("video/"))
    return <video src={file.url} controls preload="metadata" playsInline className={`${box} object-contain`} aria-label={file.name} />;
  const inside =
    file.kind === "file" && file.url && file.mime.startsWith("image/") ? (
      // A short-lived signed address of a private file, which the image optimizer cannot fetch.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={file.url} alt={file.name} className="size-full object-contain" />
    ) : file.kind === "link" ? (
      <Link2 className="size-10 text-muted-foreground" aria-hidden />
    ) : (
      <FileText className="size-10 text-muted-foreground" aria-hidden />
    );
  // A link is opened from its name.
  if (file.kind === "link") return <div className={box}>{inside}</div>;
  if (!file.url)
    return (
      <div className={`${box} flex-col gap-2 p-2 text-center text-xs text-muted-foreground`}>
        {inside}
        {t("noPreview")}
      </div>
    );
  return (
    <a href={file.url} target="_blank" rel="noopener noreferrer" className={box} aria-label={t("open", { name: file.name })}>
      {inside}
    </a>
  );
}

// The designs and links of a post. The browser uploads straight to storage; the server then reads
// the stored bytes before the file is listed.
export function PostFiles({
  post,
  files: read,
  canEdit,
  onBusy,
}: {
  post: PostDetail;
  files: PostFile[];
  canEdit: boolean;
  onBusy: (busy: boolean) => void;
}) {
  const t = useTranslations("content");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const format = useFormatter();
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"upload" | "other" | null>(null);
  const [, startRefresh] = useTransition();
  const [asking, setAsking] = useState<Asking | null>(null);
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  // Every read of the page signs new addresses; the first one of each file is kept while it lasts.
  const [shown, setShown] = useState({ read, files: read });
  if (shown.read !== read) setShown({ read, files: keepAddresses(shown.files, read) });
  const files = shown.files;
  const editable = canEdit && post.status !== "with_client" && post.status !== "posted";
  const full = files.length >= WORK_FILES_PER_POST;

  function ask(change: Asking) {
    if (change.title === "remove" || post.status === "approved") setAsking(change);
    else change.run();
  }

  // Runs one change to the end. The page is read again whatever happened: a call that failed on the
  // way back may still have changed the post.
  async function change(kind: "upload" | "other", action: () => Promise<ActionResult>, done?: () => void, invalid?: string) {
    setError(null);
    setBusy(kind);
    onBusy(true);
    try {
      const res = await action();
      if (res.ok) done?.();
      else setError(res.error === "invalid_input" && invalid ? invalid : te(res.error));
    } catch {
      setError(te("unknown"));
    } finally {
      // Busy until the page has been read again: until then the editor holds the old edit number.
      // Updates made in this transition appear together with what was read.
      startRefresh(() => {
        router.refresh();
        setBusy(null);
        onBusy(false);
      });
    }
  }

  function upload(file: File, kind: SniffedFile) {
    void change("upload", async () => {
      const path = `${post.agencyId}/${post.clientId}/${crypto.randomUUID()}.${kind.ext}`;
      // Wrapped, so storage is told the type the bytes show and not the one the browser guessed.
      const { error: failed } = await createSupabaseBrowserClient()
        .storage.from("work-files")
        .upload(path, new Blob([file], { type: kind.mime }), { upsert: false });
      if (failed) return { ok: false, error: storageErrorCode(failed) };
      return registerWorkFileAction(locale, post.id, path, Array.from(file.name).slice(0, 255).join(""));
    });
  }

  async function choose(file: File) {
    setError(null);
    if (file.size > WORK_FILE_MAX_BYTES) return setError(te("file_too_large"));
    const head = new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer());
    const kind = sniffWorkFile(head);
    if (!kind) return setError(t(isQuickTime(head) ? "files.mov" : "files.unsupported"));
    ask({ title: "add", name: file.name, run: () => upload(file, kind) });
  }

  function addLink(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const clear = () => {
      setUrl("");
      setName("");
    };
    ask({
      title: "add",
      name: name || url,
      run: () => void change("other", () => addWorkLinkAction(locale, post.id, url, name), clear, t("files.badLink")),
    });
  }

  if (!editable && files.length === 0) return null;

  return (
    <section className="flex flex-col gap-3 rounded-2xl border p-4" data-testid="post-files">
      <h2 className="font-semibold">{t("files.title")}</h2>
      {files.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("files.empty")}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {files.map((f) => (
            <li key={f.id} className="flex min-w-0 flex-col gap-1.5" data-testid="post-file">
              <Preview file={f} />
              {f.kind === "link" && f.url ? (
                // Directed by the name itself, so a long one is cut at its end in either language.
                <a href={f.url} target="_blank" rel="noopener noreferrer" dir={textDirection(f.name)} className="align-page truncate text-sm underline underline-offset-4">
                  {f.name}
                </a>
              ) : (
                <p dir={textDirection(f.name)} className="align-page truncate text-sm" title={f.name}>
                  {f.name}
                </p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted-foreground">
                <span>{f.kind === "file" ? formatSize(format, f.sizeBytes) : t("files.link")}</span>
                {editable && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy !== null}
                    aria-label={t("files.removeName", { name: f.name })}
                    data-testid="file-remove"
                    onClick={() => ask({ title: "remove", name: f.name, run: () => void change("other", () => removeWorkFileAction(locale, f.id)) })}
                  >
                    {t("files.remove")}
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {editable &&
        (full ? (
          <p className="text-sm text-muted-foreground" data-testid="files-full">
            {t("files.full")}
          </p>
        ) : (
          <div className="flex flex-col gap-4 border-t pt-3">
            <div className="flex max-w-md flex-col gap-1.5">
              <Label htmlFor="fileUpload">{t("files.upload")}</Label>
              <Input
                id="fileUpload"
                data-testid="file-upload"
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.gif,.mp4,.pdf"
                disabled={busy !== null}
                onChange={(e) => {
                  const input = e.currentTarget;
                  const file = input.files?.[0];
                  // Cleared straight away, so the same file can be chosen again.
                  input.value = "";
                  if (file) void choose(file).catch(() => setError(te("unknown")));
                }}
              />
              <p className="text-xs text-muted-foreground">{t("files.hint")}</p>
            </div>
            <form onSubmit={addLink} noValidate className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <Label htmlFor="linkUrl">{t("files.linkUrl")}</Label>
                <Input id="linkUrl" type="url" dir="ltr" value={url} onChange={(e) => setUrl(e.target.value)} />
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <Label htmlFor="linkName">{t("files.linkName")}</Label>
                <Input id="linkName" dir="auto" maxLength={255} value={name} onChange={(e) => setName(e.target.value)} />
              </div>
              <Button type="submit" size="sm" variant="outline" disabled={busy !== null || !url.trim()} data-testid="link-add">
                {t("files.addLink")}
              </Button>
            </form>
          </div>
        ))}

      {busy === "upload" && (
        <p role="status" className="text-sm text-muted-foreground">
          {t("files.uploading")}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive" data-testid="files-error">
          {error}
        </p>
      )}

      <Dialog open={asking !== null} onOpenChange={(open) => !open && setAsking(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(asking?.title === "remove" ? "files.remove" : "files.add")}</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              {post.status === "approved" ? t("editApproved") : t.rich("files.removeConfirm", { name: asking?.name ?? "", bdi: (chunks) => <bdi>{chunks}</bdi> })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                {tc("cancel")}
              </Button>
            </DialogClose>
            <Button
              type="button"
              variant={asking?.title === "remove" ? "destructive" : "default"}
              data-testid="files-confirm"
              onClick={() => {
                const what = asking;
                setAsking(null);
                what?.run();
              }}
            >
              {t(asking?.title === "remove" ? "files.remove" : "files.add")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
