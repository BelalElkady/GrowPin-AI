"use client";

import { CheckIcon, ChevronsUpDownIcon, PlusIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Link } from "@/i18n/navigation";

export function AgencySwitcher({
  agencies,
  currentId,
  onNavigate,
}: {
  agencies: { id: string; name: string }[];
  currentId: string;
  onNavigate?: () => void;
}) {
  const t = useTranslations("shell");
  const current = agencies.find((a) => a.id === currentId);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          data-testid="agency-switcher"
          aria-label={t("switchAgency")}
          className="w-full justify-between"
        >
          <span className="truncate">{current?.name ?? t("switchAgency")}</span>
          <ChevronsUpDownIcon aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-56">
        <DropdownMenuLabel>{t("yourAgencies")}</DropdownMenuLabel>
        {agencies.map((a) => (
          <DropdownMenuItem key={a.id} asChild>
            <Link
              href={`/app/${a.id}`}
              data-testid={`agency-option-${a.id}`}
              onClick={onNavigate}
            >
              <span className="flex-1 truncate">{a.name}</span>
              {a.id === currentId && <CheckIcon aria-hidden />}
            </Link>
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link
            href="/app/new-agency"
            data-testid="create-agency-link"
            onClick={onNavigate}
          >
            <PlusIcon aria-hidden />
            {t("createAgency")}
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
