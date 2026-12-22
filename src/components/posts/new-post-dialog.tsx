"use client";

import { PlusIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import { textDirection } from "@/lib/i18n/direction";
import { createPostAction } from "@/lib/posts/actions";
import { POST_LANGUAGES, type PostLanguage } from "@/lib/posts/content";
import { type Channel, CHANNELS } from "@/lib/reports/channels";

const selectClass = "h-10 rounded-xl border border-input bg-popover px-3 text-sm";

export function NewPostDialog({ agencyId, clients, clientId }: { agencyId: string; clients: { id: string; name: string }[]; clientId: string | null }) {
  const t = useTranslations("content");
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" data-testid="new-post" onClick={() => setOpen(true)}>
        <PlusIcon aria-hidden />
        {t("newPost")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("newPost")}</DialogTitle>
            <DialogDescription>{t("newPostHint")}</DialogDescription>
          </DialogHeader>
          {/* Mounted only while open, so it always starts empty. */}
          {open && <NewPostForm agencyId={agencyId} clients={clients} clientId={clientId} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

function NewPostForm({ agencyId, clients, clientId }: { agencyId: string; clients: { id: string; name: string }[]; clientId: string | null }) {
  const t = useTranslations("content");
  const tch = useTranslations("runs.calendar.channel");
  const tl = useTranslations("runs.calendar.languages");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [client, setClient] = useState(clientId ?? clients[0]?.id ?? "");
  const [channel, setChannel] = useState<Channel>("instagram");
  const [language, setLanguage] = useState<PostLanguage>(locale);
  const [topic, setTopic] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await createPostAction(locale, { clientId: client, channel, language, topic, on: date || null, time: (date && time) || null });
      if (res.ok) router.push(`/app/${agencyId}/content/${res.data.id}`);
      else setError(res.error);
    });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" data-testid="new-post-form">
      {clientId === null && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="postClient">{t("client")}</Label>
          <select id="postClient" className={selectClass} value={client} onChange={(e) => setClient(e.target.value)}>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor="postChannel">{t("channel")}</Label>
          <select id="postChannel" className={selectClass} value={channel} onChange={(e) => setChannel(e.target.value as Channel)}>
            {CHANNELS.map((c) => (
              <option key={c} value={c}>
                {tch(c)}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="postLanguage">{t("language")}</Label>
          <select id="postLanguage" className={selectClass} value={language} onChange={(e) => setLanguage(e.target.value as PostLanguage)}>
            {POST_LANGUAGES.map((l) => (
              <option key={l} value={l}>
                {tl(l)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="postTopic">{t("topic")}</Label>
        <Input id="postTopic" dir={textDirection(topic)} value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={500} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor="postDate">{t("date")}</Label>
          <Input id="postDate" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="postTime">{t("time")}</Label>
          <Input id="postTime" type="time" value={time} onChange={(e) => setTime(e.target.value)} disabled={!date} />
        </div>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {te(error)}
        </p>
      )}
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            {tc("cancel")}
          </Button>
        </DialogClose>
        <Button type="submit" disabled={pending || !client} data-testid="new-post-submit">
          {t("create")}
        </Button>
      </DialogFooter>
    </form>
  );
}
