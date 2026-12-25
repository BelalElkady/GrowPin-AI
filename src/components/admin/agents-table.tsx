import { useTranslations } from "next-intl";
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
import type { AgentRow } from "@/lib/admin/queries";

export function AgentsTable({ agents, locale }: { agents: AgentRow[]; locale: string }) {
  const t = useTranslations("admin");
  return (
    <Table data-testid="agents-table">
      <TableHeader>
        <TableRow>
          <TableHead>{t("agents.name")}</TableHead>
          <TableHead>{t("agents.kind")}</TableHead>
          <TableHead>{t("agents.model")}</TableHead>
          <TableHead>{t("agents.maxTokens")}</TableHead>
          <TableHead>{t("agents.status")}</TableHead>
          <TableHead>{t("agents.version")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {agents.map((a) => (
          <TableRow key={a.key} data-testid={`agent-row-${a.key}`}>
            <TableCell>
              <Link
                href={`/admin/agents/${a.key}`}
                className="font-medium text-foreground underline dark:text-primary underline-offset-4"
              >
                {locale === "ar" ? a.name_ar : a.name_en}
              </Link>
            </TableCell>
            <TableCell>{t(`kinds.${a.kind}`)}</TableCell>
            <TableCell dir="ltr" className="text-start">
              {a.model}
            </TableCell>
            <TableCell data-testid={`agent-max-tokens-${a.key}`}>{a.max_tokens}</TableCell>
            <TableCell>
              <Badge variant={a.active ? "default" : "outline"}>
                {a.active ? t("agents.active") : t("agents.inactive")}
              </Badge>
            </TableCell>
            <TableCell>{a.active_version ?? "-"}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
