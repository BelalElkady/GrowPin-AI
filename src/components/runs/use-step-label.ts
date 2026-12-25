import { useTranslations } from "next-intl";
import { stepName } from "@/lib/runs/step-name";

// A step's label in the reader's language: who does it, what it is, and both together.
export function useStepLabel(run: { flow: number; managers?: readonly string[] }) {
  const t = useTranslations("runs.detail.steps");
  const ta = useTranslations("runs.agents");
  const tp = useTranslations("accounts.platform");
  return (key: string) => {
    const { step, who, n, platform } = stepName(key, run);
    const by = who ? (ta.has(who) ? ta(who) : who) : platform ? tp(platform) : null;
    const work = step ? t(step, { n: n ?? "" }) : null;
    return { by, work, full: [by, work].filter(Boolean).join(": ") };
  };
}
