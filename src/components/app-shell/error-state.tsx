"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

// What a page shows when it could not be loaded: what happened, a way to try again and a way out. It has
// no GrowPin branding, because a page a client opens can show it too; those leave out `homeHref`.
export function ErrorState({ retry, homeHref }: { retry: () => void; homeHref?: string }) {
  const t = useTranslations("errorPage");
  const tc = useTranslations("common");
  return (
    <div className="flex flex-1 items-center justify-center p-6" data-testid="page-error">
      <div role="alert" className="flex max-w-md flex-col items-center gap-3 text-center">
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("body")}</p>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          <Button type="button" onClick={() => retry()}>
            {tc("retry")}
          </Button>
          {homeHref && (
            <Button variant="outline" asChild>
              <Link href={homeHref}>{t("home")}</Link>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
