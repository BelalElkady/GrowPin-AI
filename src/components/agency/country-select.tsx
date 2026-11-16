"use client";

import { useTranslations } from "next-intl";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const NO_COUNTRY = "none";

export function CountrySelect({
  id,
  countries,
  value,
  onChange,
  disabled,
}: {
  id: string;
  countries: { code: string; label: string }[];
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  const t = useTranslations("onboarding");
  return (
    <Select value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger id={id} data-testid="country-select" className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {countries.map((c) => (
          <SelectItem key={c.code} value={c.code}>
            {c.label}
          </SelectItem>
        ))}
        <SelectItem value={NO_COUNTRY}>{t("countryOther")}</SelectItem>
      </SelectContent>
    </Select>
  );
}
