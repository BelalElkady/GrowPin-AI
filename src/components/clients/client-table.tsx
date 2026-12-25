import { useTranslations } from "next-intl";
import { MemberAvatars } from "@/components/clients/member-avatars";
import { WebsiteLink } from "@/components/clients/website-link";
import { ProjectActions } from "@/components/projects/project-actions";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Link } from "@/i18n/navigation";
import { FIELDS } from "@/lib/knowledge/fields";
import type { ClientSummary } from "@/lib/clients/queries";

export function ClientTable({
  agencyId,
  clients,
  canEdit,
  canDelete,
}: {
  agencyId: string;
  clients: ClientSummary[];
  canEdit: boolean;
  canDelete: boolean;
}) {
  const t = useTranslations("clients.table");
  const tc = useTranslations("clients");
  const required = FIELDS.filter((f) => f.required).length || 1;
  return (
    <Table data-testid="client-table">
      <TableHeader>
        <TableRow>
          <TableHead>{t("name")}</TableHead>
          <TableHead>{t("website")}</TableHead>
          <TableHead>{t("team")}</TableHead>
          <TableHead>{t("gaps")}</TableHead>
          {canEdit && (
            <TableHead className="w-12">
              <span className="sr-only">{t("actions")}</span>
            </TableHead>
          )}
        </TableRow>
      </TableHeader>
      <TableBody>
        {clients.map((c) => (
          <TableRow key={c.id} data-testid="client-row">
            <TableCell className="font-medium">
              <Link
                href={`/app/${agencyId}/projects/${c.id}`}
                className="flex items-center gap-3 underline-offset-4 hover:underline"
              >
                <span
                  className="flex size-9 items-center justify-center rounded-full bg-primary/15 text-sm font-bold text-chart-1"
                  aria-hidden
                >
                  {c.name.trim().slice(0, 1).toUpperCase() || "?"}
                </span>
                {c.name}
              </Link>
              {!c.setupDone && (
                <Badge variant="warning" className="ms-12" data-testid={`client-setup-open-${c.id}`}>
                  {tc("setupOpen")}
                </Badge>
              )}
            </TableCell>
            <TableCell>
              <WebsiteLink website={c.website} />
            </TableCell>
            <TableCell>
              <MemberAvatars members={c.members} />
            </TableCell>
            <TableCell>
              <div className="flex items-center gap-3">
                <div
                  className="h-2 w-24 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-label={t("gaps")}
                  aria-valuenow={Math.round(
                    ((required - Math.min(required, c.gapCount)) / required) *
                      100,
                  )}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{
                      width: `${Math.round(((required - Math.min(required, c.gapCount)) / required) * 100)}%`,
                    }}
                  />
                </div>
                <span
                  data-testid={`client-gaps-badge-${c.id}`}
                  className={
                    "rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums " +
                    (c.gapCount > 0
                      ? "bg-warning/12 text-warning ring-1 ring-warning/35 ring-inset"
                      : "bg-success/12 text-success ring-1 ring-success/30 ring-inset")
                  }
                >
                  {c.gapCount}
                </span>
              </div>
            </TableCell>
            {canEdit && (
              <TableCell className="text-end">
                <ProjectActions
                  agencyId={agencyId}
                  project={{ id: c.id, name: c.name, website: c.website, setupDone: c.setupDone }}
                  canDelete={canDelete}
                  place="list"
                />
              </TableCell>
            )}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
