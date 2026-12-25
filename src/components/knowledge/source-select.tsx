"use client";

import { useTranslations } from "next-intl";
import { NativeSelect } from "@/components/ui/native-select";
import { type FactSource, USER_SOURCES } from "@/lib/knowledge/sources";

// Offers the sources a person can pick directly, plus `extra` (the file sources, when the
// client has files to cite). A source already on the fact stays listed so it displays.
export function SourceSelect({
  value,
  onChange,
  testId,
  id,
  extra = [],
}: {
  value: FactSource;
  onChange: (v: FactSource) => void;
  testId: string;
  id: string;
  extra?: readonly FactSource[];
}) {
  const t = useTranslations("knowledge.sources");
  const base: FactSource[] = [...USER_SOURCES, ...extra];
  const options: readonly FactSource[] = base.includes(value)
    ? base
    : [...base, value];
  return (
    <NativeSelect
      id={id}
      data-testid={testId}
      value={value}
      onChange={(e) => onChange(e.target.value as FactSource)}
    >
      {options.map((s) => (
        <option key={s} value={s}>
          {t(s)}
        </option>
      ))}
    </NativeSelect>
  );
}
