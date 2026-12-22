"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { RecordApprovalDialog, type RecordRequest } from "@/components/approvals/record-approval-dialog";
import { SendDialog, type SendRequest } from "@/components/approvals/send-dialog";
import { PostFiles } from "@/components/posts/post-files";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import type { ActionResult, ErrorCode } from "@/lib/errors";
import { textDirection } from "@/lib/i18n/direction";
import {
  approveInternalAction,
  deletePostAction,
  markPostedAction,
  returnToDraftAction,
  savePostAction,
  submitForReviewAction,
  unmarkPostedAction,
} from "@/lib/posts/actions";
import { editableFields, fieldName, INTERNAL_FIELDS, type PostContent, type PostIssue, postIssues, sendable } from "@/lib/posts/content";
import type { PostFile } from "@/lib/posts/files";
import type { PostDetail } from "@/lib/posts/queries";
import { limitCounts } from "@/lib/reports/channels";
import { cn } from "@/lib/utils";

// Parts written over several lines, with the height they start at.
const LINES: Record<string, number> = { body: 16, script: 8, caption: 5, on_screen: 2, pinned_comment: 2, meta_description: 3, visual_direction: 3 };

const inputClass =
  "w-full rounded-xl border border-input bg-transparent px-3.5 py-2 text-sm outline-none field-sizing-content focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 read-only:border-transparent read-only:bg-muted/50 dark:bg-input/30";

// A part's name as the channel calls it, without its language.
function usePartName(channel: string) {
  const t = useTranslations("reports.posts");
  const tc = useTranslations("content");
  return (part: string) => {
    // Parts the report heads a post with, so it has no label of its own for them.
    if (part === "topic" || part === "category" || part === "pillar") return tc(part);
    if (part === "format") return t("format");
    const own = `channelPart.${channel}.${part}`;
    return t.has(own) ? t(own) : t(`part.${part}`);
  };
}

function useFieldLabel(channel: string) {
  const t = useTranslations("reports.posts");
  const partName = usePartName(channel);
  return (field: string) => {
    const { part, language } = fieldName(field);
    return language ? `${partName(part)} · ${t(language === "ar" ? "arabic" : "english")}` : partName(part);
  };
}

function IssueList({ channel, issues }: { channel: string; issues: PostIssue[] }) {
  const t = useTranslations("content.issues");
  const tu = useTranslations("reports.posts.units");
  const label = useFieldLabel(channel);
  if (issues.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm" data-testid="post-issues">
      <p className="font-semibold">{t("title")}</p>
      <ul className="list-inside list-disc">
        {issues.map((i, k) => (
          <li key={k}>
            {i.kind === "empty"
              ? t("empty", { field: label(i.field) })
              : t(i.min !== undefined && i.got < i.min ? "under" : "over", {
                  field: label(i.field),
                  got: i.got,
                  limit: i.min !== undefined && i.got < i.min ? i.min : i.max,
                  unit: tu(i.unit),
                })}
          </li>
        ))}
      </ul>
    </div>
  );
}

// The text of a post and the steps of its life. What can be done depends on its status and on
// who is looking.
export function PostEditor({
  post,
  files,
  zone,
  canEdit,
  manager,
}: {
  post: PostDetail;
  files: PostFile[];
  zone: string;
  canEdit: boolean;
  manager: boolean;
}) {
  const t = useTranslations("content");
  const ta = useTranslations("approvals");
  const te = useTranslations("errors");
  const tr = useTranslations("reports.posts");
  const tu = useTranslations("reports.posts.units");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const label = useFieldLabel(post.channel);
  const partName = usePartName(post.channel);
  const fields = editableFields(post.channel, post.language);

  // `base` is the edit the text on screen started from: saving and approving name it, so neither can
  // overwrite or pass a change nobody here has seen.
  const fromPost = () => ({ base: post.editVersion, stored: post.content, values: post.content });
  const [draft, setDraft] = useState(fromPost);
  const [unlocked, setUnlocked] = useState(false);
  const [asking, setAsking] = useState<"edit" | "return" | "delete" | null>(null);
  const [sending, setSending] = useState<SendRequest | null>(null);
  const [recording, setRecording] = useState<RecordRequest | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  // While a file is added or removed the post's edit number moves, so text is not saved meanwhile.
  const [filesBusy, setFilesBusy] = useState(false);

  const dirty = fields.some((f) => (draft.values[f] ?? "") !== (draft.stored[f] ?? ""));
  // A newer text replaces the one on screen only while nothing typed would be lost. A newer edit
  // that did not touch the text (a file added or removed) does not make what is being typed stale.
  if (post.editVersion > draft.base) {
    if (!dirty) setDraft(fromPost());
    else if (fields.every((f) => (post.content[f] ?? "") === (draft.stored[f] ?? ""))) setDraft({ ...draft, base: post.editVersion });
  }
  // An approval that comes later is asked about again.
  if (unlocked && post.status !== "approved") setUnlocked(false);

  const sent = post.status === "with_client" || post.status === "posted";
  const approvedLock = post.status === "approved" && !unlocked;
  const readOnly = !canEdit || sent || approvedLock;
  const counts = limitCounts(post.channel, draft.values);
  const issues = postIssues(post.channel, post.language, draft.values);
  const canSend = sendable(post.status, post.internalReview);
  // Neither sending nor an approval may leave out what is typed, or go round what needs fixing.
  const settled = !pending && !dirty && !filesBusy && issues.length === 0;

  function step(action: () => Promise<ActionResult<unknown>>, done?: () => void) {
    setError(null);
    startTransition(async () => {
      const res = await action();
      if (res.ok) done?.();
      else setError(res.error);
    });
  }

  const returnToDraft = () => step(() => returnToDraftAction(locale, post.id));

  function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const sentContent: PostContent = Object.fromEntries(Object.entries(draft.values).filter(([, v]) => v));
    setError(null);
    startTransition(async () => {
      const res = await savePostAction(locale, post.id, draft.base, sentContent as Record<string, string>);
      if (!res.ok) return setError(res.error);
      setDraft((d) => ({ ...d, base: res.data.version, stored: sentContent }));
      toast.success(t("saved"));
    });
  }

  async function copy() {
    const text = fields
      .filter((f) => draft.values[f])
      .map((f) => `${label(f)}:\n${draft.values[f]}`)
      .join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("copied"));
    } catch {
      toast.error(te("unknown"));
    }
  }

  const button = (key: string, onClick: () => void, variant: "default" | "outline" = "outline") => (
    <Button type="button" size="sm" variant={variant} disabled={pending || dirty || filesBusy} onClick={onClick} data-testid={`post-${key}`}>
      {t(`actions.${key}`)}
    </Button>
  );

  const field = (f: string) => {
    const { part, language } = fieldName(f);
    const value = draft.values[f] ?? "";
    if (!canEdit && !value) return null;
    // A slug is Latin words in every language.
    const dir = part === "slug" ? "ltr" : language ? (language === "ar" ? "rtl" : "ltr") : textDirection(value);
    const count = counts.find((c) => c.field === f);
    const over = count && count.pieces > 0 && (count.got > count.max || (count.min !== undefined && count.got < count.min));
    const props = {
      id: `field-${f}`,
      value,
      dir,
      lang: language ?? undefined,
      readOnly,
      className: inputClass,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft({ ...draft, values: { ...draft.values, [f]: e.target.value } }),
    };
    return (
      <div key={f} className="flex flex-col gap-1.5">
        <label htmlFor={`field-${f}`} className="text-sm font-medium">
          {partName(part)}
        </label>
        {!canEdit ? (
          <p id={`field-${f}`} dir={dir} lang={language ?? undefined} className="align-page whitespace-pre-wrap break-words rounded-xl bg-muted/50 px-3.5 py-2 text-sm">
            {value}
          </p>
        ) : LINES[part] ? (
          <textarea {...props} rows={LINES[part]} style={{ minHeight: `${LINES[part] * 1.25 + 1}rem` }} />
        ) : (
          <input {...props} />
        )}
        {canEdit && count && (
          <p className={cn("self-end text-xs tabular-nums", over ? "font-semibold text-warning" : "text-muted-foreground")} data-testid={`count-${f}`}>
            <bdi dir="ltr">
              {count.got} / {count.min ? `${count.min}–${count.max}` : count.max}
            </bdi>{" "}
            {tu(count.unit)}
            {count.pieces > 1 && ` · ${t("longest", { pieces: count.pieces })}`}
          </p>
        )}
      </div>
    );
  };

  const group = (key: string, heading: string | null, names: string[]) => {
    const shown = names.map(field).filter(Boolean);
    if (shown.length === 0) return null;
    return (
      <section key={key} className="flex flex-col gap-4" data-testid={`post-group-${key}`}>
        {heading && <h2 className="border-b pb-1 text-lg font-semibold">{heading}</h2>}
        {shown}
      </section>
    );
  };
  const internal = (f: string) => (INTERNAL_FIELDS as readonly string[]).includes(f);
  // For text that the post's new status no longer lets this person save.
  const keepText = (
    <div className="flex flex-wrap gap-2">
      <Button type="button" size="sm" variant="outline" onClick={copy} data-testid="conflict-copy">
        {t("copyText")}
      </Button>
      <Button type="button" size="sm" variant="outline" onClick={() => window.location.reload()} data-testid="conflict-reload">
        {t("reload")}
      </Button>
    </div>
  );
  const languages = post.language === "both" ? (["ar", "en"] as const) : ([post.language] as const);

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2" data-testid="post-actions">
          {post.internalReview && (post.status === "draft" || post.status === "changes_requested") &&
            button("submit", () => step(() => submitForReviewAction(locale, post.id)), "default")}
          {manager && post.status === "internal_review" && button("approve", () => step(() => approveInternalAction(locale, post.id, draft.base)), "default")}
          {(post.status === "internal_review" || post.status === "ready") && button("return", returnToDraft)}
          {canSend && (
            <Button
              type="button"
              size="sm"
              disabled={!settled}
              onClick={() => setSending({ agencyId: post.agencyId, clientId: post.clientId, zone, posts: [{ id: post.id, base: draft.base, topic: post.content.topic ?? "" }] })}
              data-testid="post-send"
            >
              {ta("send.action")}
            </Button>
          )}
          {(canSend || post.status === "with_client") && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!settled}
              onClick={() => setRecording({ postId: post.id, clientId: post.clientId, base: draft.base })}
              data-testid="post-record"
            >
              {ta("record.action")}
            </Button>
          )}
          {post.status === "approved" && button("markPosted", () => step(() => markPostedAction(locale, post.id)), "default")}
          {post.status === "approved" && button("return", () => setAsking("return"))}
          {post.status === "posted" && button("unmarkPosted", () => step(() => unmarkPostedAction(locale, post.id)))}
          {post.revision === 0 && (
            <Button type="button" size="sm" variant="destructive" className="ms-auto" disabled={pending} onClick={() => setAsking("delete")} data-testid="post-delete">
              {t("actions.delete")}
            </Button>
          )}
        </div>
      )}
      {!readOnly && dirty && (
        <p className="text-xs text-muted-foreground" data-testid="post-save-first">
          {t("saveFirst")}
        </p>
      )}

      {canEdit && sent && (
        <p className="text-sm text-muted-foreground" data-testid="post-locked">
          {t(post.status === "posted" ? "lockedPosted" : "lockedWithClient")}
        </p>
      )}
      {canEdit && approvedLock && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3 text-sm">
          <p className="flex-1">{t("approvedHint")}</p>
          <Button type="button" size="sm" variant="outline" onClick={() => setAsking("edit")} data-testid="post-edit">
            {t("actions.edit")}
          </Button>
        </div>
      )}
      {canEdit && post.status === "ready" && <p className="text-sm text-muted-foreground">{t("readyHint")}</p>}

      {error === "post_conflict" ? (
        <div role="alert" className="flex flex-col gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm" data-testid="post-conflict">
          <p>{te(error)}</p>
          {keepText}
        </div>
      ) : (
        error && (
          <p role="alert" className="text-sm text-destructive" data-testid="post-error">
            {te(error)}
          </p>
        )
      )}

      {canEdit && readOnly && dirty && error !== "post_conflict" && (
        <div role="alert" className="flex flex-col gap-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm" data-testid="post-stranded">
          <p>{t("stranded")}</p>
          {keepText}
        </div>
      )}

      <PostFiles post={post} files={files} canEdit={canEdit} onBusy={setFilesBusy} />

      {!readOnly && <IssueList channel={post.channel} issues={issues} />}

      <form onSubmit={save} className="flex flex-col gap-6" data-testid="post-form">
        {group(
          "topic",
          null,
          fields.filter((f) => !fieldName(f).language && !internal(f)),
        )}
        {languages.map((l) =>
          group(
            l,
            post.language === "both" ? tr(l === "ar" ? "arabic" : "english") : null,
            fields.filter((f) => fieldName(f).language === l),
          ),
        )}
        {group(
          "notes",
          t("notes"),
          fields.filter(internal),
        )}
        {!readOnly && (
          <div className={cn("flex justify-end border-t py-3", dirty && "sticky bottom-0 bg-background")}>
            <Button type="submit" disabled={pending || !dirty || filesBusy} data-testid="post-save">
              {tc("save")}
            </Button>
          </div>
        )}
      </form>

      <SendDialog request={sending} onClose={() => setSending(null)} />
      <RecordApprovalDialog request={recording} onClose={() => setRecording(null)} />

      <Dialog open={asking !== null} onOpenChange={(open) => !open && setAsking(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t(`actions.${asking ?? "edit"}`)}</DialogTitle>
            <DialogDescription>{t(asking === "delete" ? "deleteConfirm" : asking === "return" ? "returnConfirm" : "editApproved")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                {tc("cancel")}
              </Button>
            </DialogClose>
            <Button
              type="button"
              variant={asking === "delete" ? "destructive" : "default"}
              data-testid="post-confirm"
              onClick={() => {
                const what = asking;
                setAsking(null);
                if (what === "edit") setUnlocked(true);
                else if (what === "return") returnToDraft();
                else step(() => deletePostAction(locale, post.id), () => router.push(`/app/${post.agencyId}/content`));
              }}
            >
              {t(`actions.${asking ?? "edit"}`)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
