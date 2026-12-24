import { useTranslations } from "next-intl";
import { QUALITY_KEY } from "@/lib/runs/office";

// What a person in the office is called: their role, never an invented name.
export function useRoleName() {
  const ta = useTranslations("runs.agents");
  const to = useTranslations("office");
  return (id: string) => (id === QUALITY_KEY ? to("quality") : ta.has(id) ? ta(id) : id);
}
