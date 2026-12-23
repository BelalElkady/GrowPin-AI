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
import { cn } from "@/lib/utils";

export function AgencySwitcher({
  agencies,
  currentId,
  canCreate,
  onNavigate,
  labelClassName,
}: {
  agencies: { id: string; name: string }[];
  currentId: string;
  // False for someone who already owns an agency: each person can own one.
  canCreate: boolean;
  onNavigate?: () => void;
  // Applied to the parts that only show when the sidebar is open.
  labelClassName?: string;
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
          <span className="flex min-w-0 items-center gap-2.5">
            <span className="grid size-5 shrink-0 place-items-center rounded bg-primary text-[11px] font-bold text-primary-foreground" aria-hidden>
              {(current?.name ?? "?").trim().charAt(0).toUpperCase()}
            </span>
            <span className={cn("truncate", labelClassName)}>{current?.name ?? t("switchAgency")}</span>
          </span>
          <ChevronsUpDownIcon aria-hidden className={labelClassName} />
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
        {canCreate && <DropdownMenuSeparator />}
        {canCreate && <DropdownMenuItem asChild>
          <Link
            href="/app/new-agency"
            data-testid="create-agency-link"
            onClick={onNavigate}
          >
            <PlusIcon aria-hidden />
            {t("createAgency")}
          </Link>
        </DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
