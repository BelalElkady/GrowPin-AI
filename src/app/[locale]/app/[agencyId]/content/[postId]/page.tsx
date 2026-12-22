import { getTranslations, setRequestLocale } from "next-intl/server";
import { PageHeader } from "@/components/app-shell/page-header";
import { Panel } from "@/components/clients/panel";
import { PostComments } from "@/components/posts/post-comments";
import { PostEditor } from "@/components/posts/post-editor";
import { PostSchedule } from "@/components/posts/post-schedule";
import { PostStatusBadge } from "@/components/posts/post-status";
import { Link } from "@/i18n/navigation";
import { canWrite, isManager } from "@/lib/agency/permissions";
import { getMembership } from "@/lib/agency/queries";
import { agencyZone } from "@/lib/agency/time-zones";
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
  const files = await listPostFiles(post.id);
  const zone = agencyZone(membership.agency);
  const title = post.content.topic || t("untitled");

  return (
    <div className="flex flex-col gap-6 px-6 py-8">
      <div className="flex flex-col gap-3">
        <Link href={post.scheduledOn ? `${back}?month=${post.scheduledOn.slice(0, 7)}` : back} className="self-start text-sm text-muted-foreground underline underline-offset-4">
          {t("back")}
        </Link>
        <PageHeader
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
        <PostEditor key={post.id} post={post} files={files} canEdit={canEdit} manager={isManager(membership.role)} />
        <aside className="flex min-w-0 flex-col gap-4">
          <PostSchedule key={`${post.scheduledOn} ${post.scheduledTime}`} post={post} zone={zone} canEdit={canEdit} />
          <PostComments postId={post.id} comments={post.comments} zone={zone} canEdit={canEdit} />
        </aside>
      </div>
    </div>
  );
}
