import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

export default function NotFound() {
  const t = useTranslations("notFoundPage");
  return (
    <main className="flex flex-1 items-center justify-center p-6" data-testid="not-found">
      <div className="flex max-w-md flex-col items-center gap-3 text-center">
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t("body")}</p>
        <Button asChild className="mt-2">
          <Link href="/">{t("home")}</Link>
        </Button>
      </div>
    </main>
  );
}
