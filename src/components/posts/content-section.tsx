import { getTranslations } from "next-intl/server";
import { ContentToolbar } from "@/components/posts/content-toolbar";
import { MonthView } from "@/components/posts/month-view";
import { NewPostDialog } from "@/components/posts/new-post-dialog";
import { PostList } from "@/components/posts/post-list";
import { Link } from "@/i18n/navigation";
import { canWrite, isManager } from "@/lib/agency/permissions";
import type { Membership } from "@/lib/agency/queries";
import { agencyZone } from "@/lib/agency/time-zones";
import { dayIn, parsePostFilters } from "@/lib/posts/filters";
import { listClientOptions, listPosts } from "@/lib/posts/queries";

// The content calendar, for the whole agency or, on a client's tab, for that client (`clientId`).
export async function ContentSection({
  membership,
  searchParams,
  clientId,
}: {
  membership: Membership;
  searchParams: Record<string, string | string[] | undefined>;
  clientId?: string;
}) {
  const agencyId = membership.agency.id;
  const zone = agencyZone(membership.agency);
  const today = dayIn(zone);
  const parsed = parsePostFilters(searchParams, today);
  const filters = clientId ? { ...parsed, clientId: null } : parsed;
  const base = clientId ? `/app/${agencyId}/clients/${clientId}` : `/app/${agencyId}/content`;
  const [t, posts, clients] = await Promise.all([
    getTranslations("content"),
    listPosts(agencyId, clientId ? { ...filters, clientId } : filters),
    listClientOptions(agencyId),
  ]);
  // Support access is read-only (rule 7).
  const canEdit = canWrite(membership.role) && !membership.support;
  const View = filters.view === "list" ? PostList : MonthView;

  return (
    <div className="flex flex-col gap-5">
      {isManager(membership.role) && !membership.agency.timeZone && (
        <p className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm" data-testid="timezone-prompt">
          {t("timeZonePrompt")}{" "}
          <Link href={`/app/${agencyId}/settings`} className="font-semibold underline underline-offset-4">
            {t("timeZoneLink")}
          </Link>
        </p>
      )}
      <ContentToolbar base={base} keep={clientId ? { tab: "content" } : {}} filters={filters} clients={clientId ? null : clients}>
        {canEdit && clients.length > 0 && <NewPostDialog agencyId={agencyId} clients={clients} clientId={clientId ?? null} />}
      </ContentToolbar>
      <View agencyId={agencyId} posts={posts} month={filters.month} zone={zone} today={today} canEdit={canEdit} showClient={!clientId} />
    </div>
  );
}
