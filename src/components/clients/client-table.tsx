import { useTranslations } from "next-intl";
import { MemberAvatars } from "@/components/clients/member-avatars";
import { WebsiteLink } from "@/components/clients/website-link";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Link } from "@/i18n/navigation";
import type { ClientSummary } from "@/lib/clients/queries";

export function ClientTable({
  agencyId,
  clients,
}: {
  agencyId: string;
  clients: ClientSummary[];
}) {
  const t = useTranslations("clients.table");
  return (
    <Table data-testid="client-table">
      <TableHeader>
        <TableRow>
          <TableHead>{t("name")}</TableHead>
          <TableHead>{t("website")}</TableHead>
          <TableHead>{t("team")}</TableHead>
          <TableHead>{t("gaps")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {clients.map((c) => (
          <TableRow key={c.id} data-testid="client-row">
            <TableCell className="font-medium">
              <Link
                href={`/app/${agencyId}/clients/${c.id}`}
                className="underline-offset-4 hover:underline"
              >
                {c.name}
              </Link>
            </TableCell>
            <TableCell>
              <WebsiteLink website={c.website} />
            </TableCell>
            <TableCell>
              <MemberAvatars members={c.members} />
            </TableCell>
            <TableCell>
              <span
                data-testid={`client-gaps-badge-${c.id}`}
                className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium"
              >
                {c.gapCount}
              </span>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
