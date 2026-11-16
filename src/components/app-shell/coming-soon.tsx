import { ConstructionIcon } from "lucide-react";
import { getTranslations } from "next-intl/server";

export type ComingSoonSection = "deliverables" | "runs" | "brandKit" | "billing";

export async function ComingSoon({ section }: { section: ComingSoonSection }) {
  const t = await getTranslations();
  return (
    <section
      data-testid="coming-soon"
      className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center"
    >
      <ConstructionIcon className="size-10 text-primary" aria-hidden />
      <h1 className="text-2xl font-bold">{t(`nav.${section}`)}</h1>
      <p className="text-lg font-medium">{t("soon.title")}</p>
      <p className="max-w-md text-sm text-muted-foreground">{t("soon.body")}</p>
    </section>
  );
}
