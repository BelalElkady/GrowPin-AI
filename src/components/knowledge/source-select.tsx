"use client";

import { useTranslations } from "next-intl";
import { type FactSource, USER_SOURCES } from "@/lib/knowledge/sources";

// Offers the sources a person can pick directly. A reference source already on
// the fact stays listed so the current value displays.
export function SourceSelect({
  value,
  onChange,
  testId,
  id,
}: {
  value: FactSource;
  onChange: (v: FactSource) => void;
  testId: string;
  id: string;
}) {
  const t = useTranslations("knowledge.sources");
  const options: readonly FactSource[] = (
    USER_SOURCES as readonly FactSource[]
  ).includes(value)
    ? USER_SOURCES
    : [...USER_SOURCES, value];
  return (
    <select
      id={id}
      data-testid={testId}
      value={value}
      onChange={(e) => onChange(e.target.value as FactSource)}
      className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
    >
      {options.map((s) => (
        <option key={s} value={s}>
          {t(s)}
        </option>
      ))}
    </select>
  );
}
