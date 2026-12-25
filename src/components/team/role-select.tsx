"use client";

import { useTranslations } from "next-intl";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { AgencyRole } from "@/lib/agency/permissions";

export function RoleSelect({
  value,
  options,
  onChange,
  disabled,
  testId,
  id,
  ariaLabel,
  inForm = false,
}: {
  value: AgencyRole;
  options: AgencyRole[];
  onChange: (role: AgencyRole) => void;
  disabled?: boolean;
  testId?: string;
  id?: string;
  ariaLabel?: string;
  // In a form it matches the text boxes around it; in a table row it stays small.
  inForm?: boolean;
}) {
  const t = useTranslations("team.roles");
  const list = options.includes(value) ? options : [value, ...options];
  return (
    <Select
      value={value}
      onValueChange={(v) => onChange(v as AgencyRole)}
      disabled={disabled}
    >
      <SelectTrigger
        id={id}
        data-testid={testId}
        aria-label={ariaLabel}
        size={inForm ? "default" : "sm"}
        className={inForm ? "w-full" : "w-36"}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {list.map((r) => (
          <SelectItem key={r} value={r} data-testid={`role-option-${r}`}>
            {t(r)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
