import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { LinkPanel } from "@/components/approvals/link-panel";
import { DateChangedNote, PostHistory } from "@/components/approvals/post-history";
import { Panel } from "@/components/clients/panel";
import { PostComments } from "@/components/posts/post-comments";
import { PostEditor } from "@/components/posts/post-editor";
import { PostSchedule } from "@/components/posts/post-schedule";
import { PostStatusBadge } from "@/components/posts/post-status";
import { Link } from "@/i18n/navigation";
import { canWrite, isManager } from "@/lib/agency/permissions";
import { getMembership } from "@/lib/agency/queries";
import { agencyZone } from "@/lib/agency/time-zones";
import { getApprovalLink, listPostHistory } from "@/lib/approvals/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { textDirection } from "@/lib/i18n/direction";
import { listPostFiles } from "@/lib/posts/files";
import { getPost } from "@/lib/posts/queries";

export default async function PostPage({ params }: { params: Promise<{ locale: string; agencyId: string; postId: string }> }) {
  const { locale: rawLocale, agencyId, postId } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  await requireUser(locale, `/app/${agencyId}/content/${postId}`);
  const membership = await getMembership(agencyId);
  if (!membership) return null;
  const [t, tch, tl, post] = await Promise.all([
    getTranslations("content"),
    getTranslations("runs.calendar.channel"),
    getTranslations("runs.calendar.languages"),
    getPost(postId),
  ]);
  const back = `/app/${agencyId}/content`;

  // A post of another agency is treated as not found.
  if (!post || post.agencyId !== agencyId)
    return <Panel testId="post-not-found" title={t("notFoundTitle")} body={t("notFoundBody")} backHref={back} backLabel={t("back")} />;

  // Support access is read-only (rule 7).
  const canEdit = canWrite(membership.role) && !membership.support;
  const [files, history, ta] = await Promise.all([listPostFiles(post.id), listPostHistory(post.id), getTranslations("approvals.link")]);
  // The link the client has now; one that ended is told by the history.
  const newest = history[0]?.linkId ? await getApprovalLink(history[0].linkId, canEdit) : null;
  const link = newest?.state === "live" ? newest : null;
  const zone = agencyZone(membership.agency);
  const title = post.content.topic || t("untitled");

  const teb = await getTranslations("eyebrow");
  return (
    <div className="flex flex-col gap-6 px-6 py-8">
      <div className="flex flex-col gap-3">
        <Link href={post.scheduledOn ? `${back}?month=${post.scheduledOn.slice(0, 7)}` : back} className="self-start text-sm text-muted-foreground underline underline-offset-4">
          {t("back")}
        </Link>
        <PageHeader
          eyebrow={teb("post")}
          titleTestId="post-title"
          title={<span dir={textDirection(title)}>{title}</span>}
          description={
            <>
              <bdi>{post.clientName}</bdi> · {tch(post.channel)} · {tl(post.language)}
            </>
          }
          actions={<PostStatusBadge status={post.status} />}
        />
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        {/* Keyed by post, so text typed for one never shows on another. */}
        <PostEditor key={post.id} post={post} files={files} zone={zone} canEdit={canEdit} manager={isManager(membership.role)} />
        <aside className="flex min-w-0 flex-col gap-4">
          <PostSchedule key={`${post.scheduledOn} ${post.scheduledTime}`} post={post} zone={zone} canEdit={canEdit} />
          <DateChangedNote post={post} version={history[0]} />
          {link && (
            <section className="flex flex-col gap-3 rounded-xl border p-4" data-testid="post-link">
              <h2 className="font-semibold">{ta("title")}</h2>
              <LinkPanel key={link.id} linkId={link.id} initial={link} zone={zone} canEdit={canEdit} />
            </section>
          )}
          <PostHistory versions={history} zone={zone} />
          <PostComments postId={post.id} comments={post.comments} zone={zone} canEdit={canEdit} />
        </aside>
      </div>
    </div>
  );
}
