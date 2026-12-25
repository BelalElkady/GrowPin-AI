import { useTranslations } from "next-intl";

const bar = "rounded-2xl bg-muted motion-safe:animate-pulse";

// The outline of a page (a title, then its content) while it loads; the side menu stays usable.
export default function Loading() {
  const t = useTranslations("common");
  return (
    <div role="status" className="flex flex-col gap-8 px-6 py-8" data-testid="page-loading">
      <span className="sr-only">{t("loading")}</span>
      <div aria-hidden className="flex flex-col gap-3">
        <div className={`h-8 w-56 max-w-full ${bar}`} />
        <div className={`h-4 w-80 max-w-full ${bar}`} />
      </div>
      <div aria-hidden className="flex flex-col gap-4">
        <div className={`h-32 ${bar}`} />
        <div className={`h-64 ${bar}`} />
      </div>
    </div>
  );
}
