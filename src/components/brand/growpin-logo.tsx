import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { MARK, WORDMARK } from "./growpin-shapes";

// GrowPin's logo: the gp symbol and the name, sized by the height given in className. Yellow and
// white on dark, black on light. Never on pages an agency's client sees (spec 7.7).
export function GrowPinLogo({ className, nameClassName }: { className?: string; nameClassName?: string }) {
  const t = useTranslations("common");
  return (
    <span role="img" aria-label={t("appName")} data-testid="growpin-logo" className={cn("inline-flex h-7 shrink-0 items-center gap-2.5", className)}>
      <svg aria-hidden viewBox={MARK.viewBox} fill="currentColor" data-testid="growpin-mark" className="h-full w-auto shrink-0 text-foreground dark:text-primary">
        {MARK.paths.map((d) => <path key={d} d={d} />)}
      </svg>
      <svg aria-hidden viewBox={WORDMARK.viewBox} fill="currentColor" className={cn("h-[62%] w-auto shrink-0 text-foreground", nameClassName)}>
        {WORDMARK.paths.map((d) => <path key={d} d={d} />)}
      </svg>
    </span>
  );
}
