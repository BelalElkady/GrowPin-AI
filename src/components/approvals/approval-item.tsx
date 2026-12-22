"use client";

import { CheckIcon, ExternalLinkIcon, FileTextIcon, MessageSquareIcon } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { Figures } from "@/components/reports/bidi";
import { Copy, Note, usePartLabel } from "@/components/reports/calendar-posts";
import { Narrative } from "@/components/reports/narrative";
import { Button } from "@/components/ui/button";
import type { ApprovalFile, ApprovalPost } from "@/lib/approvals/queries";
import { type Decision, NOTE_MAX } from "@/lib/approvals/validate";
import { textDirection } from "@/lib/i18n/direction";
import { entryParts } from "@/lib/reports/channels";

// At least 44 px high, for a thumb.
export const tapClass = "h-auto min-h-12 min-w-0 px-3 py-2 text-base leading-tight whitespace-normal";
const cardClass = "flex min-h-12 items-center gap-3 rounded-xl border px-3 py-2 text-sm";

export type Answer = { decision: Decision; note: string | null };

function FileCard({ file }: { file: ApprovalFile }) {
  const t = useTranslations("approvals.page");
  const Icon = file.kind === "link" ? ExternalLinkIcon : FileTextIcon;
  const name = (
    <>
      <Icon className="size-5 shrink-0" aria-hidden />
      <span dir={textDirection(file.name)} className="align-page min-w-0 flex-1 wrap-anywhere">
        {file.name}
      </span>
    </>
  );
  if (!file.url)
    return (
      <div className={`${cardClass} text-muted-foreground`} data-testid="approval-file">
        {name}
        <span>{t("fileMissing")}</span>
      </div>
    );
  return (
    <a href={file.url} target="_blank" rel="noopener noreferrer" className={`${cardClass} font-medium underline underline-offset-4`} data-testid="approval-file">
      {name}
      <span className="sr-only">({t("newTab")})</span>
    </a>
  );
}

// Every design has a frame of one size, so a slow one that arrives late never moves the buttons
// from under a thumb.
function Designs({ files }: { files: ApprovalFile[] }) {
  const t = useTranslations("approvals.page");
  if (files.length === 0) return null;
  const several = files.length > 1;
  return (
    <div className="flex flex-col gap-1.5">
      <ul className="flex snap-x snap-mandatory gap-2 overflow-x-auto" aria-label={t("designs")} tabIndex={several ? 0 : undefined}>
        {files.map((f) => (
          <li key={f.id} className={`flex aspect-[4/5] max-h-[80svh] shrink-0 snap-center items-center justify-center overflow-hidden rounded-xl bg-muted ${several ? "w-[88%]" : "w-full"}`}>
            {f.kind === "video" ? (
              <video src={f.url!} controls playsInline preload="metadata" className="size-full object-contain" aria-label={f.name} />
            ) : (
              <a href={f.url!} target="_blank" rel="noopener noreferrer" className="size-full" aria-label={`${t("openImage", { name: f.name })} (${t("newTab")})`}>
                {/* A signed address of a private file, which the image optimizer cannot fetch. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={f.url!} alt={f.name} loading="lazy" className="size-full object-contain" />
              </a>
            )}
          </li>
        ))}
      </ul>
      {several && <p className="text-xs text-muted-foreground">{t("swipe", { count: files.length })}</p>}
    </div>
  );
}

function PostText({ post }: { post: ApprovalPost }) {
  const t = useTranslations("reports.posts");
  const label = usePartLabel(post.channel);
  return (
    <>
      {entryParts({ ...post.content, channel_key: post.channel }).map((p) => {
        const text = post.content[p.field];
        // An article is Markdown; it is drawn as React nodes, never as HTML.
        if (p.part === "body")
          return (
            <div key={p.field} lang={p.language!} dir={p.language === "ar" ? "rtl" : "ltr"}>
              <Narrative text={text} />
            </div>
          );
        return p.language ? (
          <Copy key={p.field} text={text} language={p.language} label={label(p)} channel={post.channel} part={p.part} />
        ) : (
          <Note key={p.field} title={label(p)} text={text} />
        );
      })}
      <Note title={t("format")} text={post.content.format} />
    </>
  );
}

// What the client typed when another answer came first: theirs to copy and send some other way.
function UnsentNote({ text }: { text: string }) {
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

// One post as the client was sent it, with its two buttons or the answer it was given.
export function ApprovalItem({
  post,
  answer,
  problem,
  sending,
  busy,
  approveStyle,
  onDecide,
}: {
  post: ApprovalPost;
  answer: Answer | null;
  problem: string | null;
  // This post's own answer is on its way, or any answer is.
  sending: boolean;
  busy: boolean;
  approveStyle: React.CSSProperties;
  onDecide: (decision: Decision, note: string | null) => void;
}) {
  const t = useTranslations("approvals.page");
  const tch = useTranslations("runs.calendar.channel");
  const format = useFormatter();
  const [asking, setAsking] = useState(false);
  // Kept until the answer is in, so a failed request loses nothing.
  const [note, setNote] = useState("");
  const outcome = useRef<HTMLDivElement>(null);
  const answered = answer !== null;
  const wasAnswered = useRef(answered);
  useEffect(() => {
    // The button that was pressed is gone, and the reader's place with it.
    if (answered && !wasAnswered.current && document.activeElement === document.body) outcome.current?.focus({ preventScroll: true });
    wasAnswered.current = answered;
  }, [answered]);

  const title = post.content.topic?.trim() || t("untitled");
  const media = post.files.filter((f) => f.url && (f.kind === "image" || f.kind === "video"));
  const others = post.files.filter((f) => !media.includes(f));
  const noteId = `note-${post.id}`;

  return (
    <li className="flex min-w-0 flex-col gap-4 rounded-2xl border bg-card p-4 wrap-anywhere" data-testid="approval-item" data-decision={answer?.decision ?? "none"}>
      <div className="flex flex-col gap-1">
        <p className="text-sm text-muted-foreground">
          {tch.has(post.channel) ? tch(post.channel) : post.channel}
          {" · "}
          {/* The stored day and time, written out as they are: no time zone moves them. */}
          {post.scheduledOn ? format.dateTime(new Date(`${post.scheduledOn}T00:00:00Z`), { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }) : t("noDate")}
          {post.scheduledTime && (
            <>
              {" · "}
              <bdi dir="ltr">{post.scheduledTime}</bdi>
            </>
          )}
        </p>
        <h2 dir={textDirection(title)} className="align-page text-lg font-bold">
          <Figures text={title} />
        </h2>
      </div>

      <Designs files={media} />
      {others.length > 0 && (
        <div className="flex flex-col gap-2">
          {others.map((f) => (
            <FileCard key={f.id} file={f} />
          ))}
        </div>
      )}
      <PostText post={post} />

      {answer ? (
        <div ref={outcome} tabIndex={-1} className="flex flex-col gap-2 rounded-xl bg-muted p-3 outline-none" data-testid="approval-answer">
          <p className={`flex items-center gap-2 font-semibold ${answer.decision === "approved" ? "text-success" : "text-warning"}`}>
            {answer.decision === "approved" ? <CheckIcon className="size-5" aria-hidden /> : <MessageSquareIcon className="size-5" aria-hidden />}
            {t(answer.decision === "approved" ? "approved" : "changesRequested")}
          </p>
          {answer.note && (
            <div className="text-sm">
              <p className="text-xs text-muted-foreground">{t("yourNote")}</p>
              <p dir={textDirection(answer.note)} className="align-page whitespace-pre-wrap">
                {answer.note}
              </p>
            </div>
          )}
          {/* Somebody answered while this was being written. */}
          {asking && note.trim() && note.trim() !== answer.note && <UnsentNote text={note.trim()} />}
        </div>
      ) : asking ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            onDecide("changes", note);
          }}
        >
          <label htmlFor={noteId} className="font-medium">
            {t("noteLabel")}
          </label>
          {/* 16 px text, so a phone does not zoom in on it. */}
          <textarea
            id={noteId}
            autoFocus
            rows={4}
            maxLength={NOTE_MAX}
            readOnly={busy}
            dir={textDirection(note)}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full rounded-xl border border-input bg-background px-3 py-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            data-testid="approval-note"
          />
          <div className="grid grid-cols-2 gap-2">
            <Button type="submit" className={tapClass} style={approveStyle} disabled={busy || !note.trim()} data-testid="approval-note-send">
              {t(sending ? "sending" : "noteSend")}
            </Button>
            <Button type="button" variant="outline" className={tapClass} disabled={busy} onClick={() => setAsking(false)}>
              {t("cancel")}
            </Button>
          </div>
        </form>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" className={tapClass} style={approveStyle} disabled={busy} onClick={() => onDecide("approved", null)} data-testid="approval-approve">
            {t(sending ? "sending" : "approve")}
          </Button>
          <Button type="button" variant="outline" className={tapClass} disabled={busy} onClick={() => setAsking(true)} data-testid="approval-changes">
            {t("requestChanges")}
          </Button>
        </div>
      )}
      {problem && (
        <p role="alert" className="text-sm font-medium text-destructive" data-testid="approval-problem">
          {problem}
        </p>
      )}
    </li>
  );
}
