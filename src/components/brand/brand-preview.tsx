import { useTranslations } from "next-intl";
import { readableOn } from "@/lib/brand/colors";
import { logoUrl } from "@/lib/brand/logo-url";
import type { BrandKit } from "@/lib/brand/queries";

// How a client sees the agency on shared pages and PDFs: always a light page, the agency's own
// name and colours, and no GrowPin branding (spec 7.7). Also the header and footer of those pages.
export function BrandHeader({ kit, plain = false }: { kit: Pick<BrandKit, "displayName" | "primaryColor" | "logoLight">; plain?: boolean }) {
  const logo = logoUrl(kit.logoLight);
  return (
    <div className={`flex items-center gap-3 border-b-4 px-4 py-3 ${plain ? "" : "bg-white"}`} style={{ borderColor: kit.primaryColor }} data-testid="brand-header">
      {logo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logo} alt="" className="h-10 w-auto max-w-40 object-contain" />
      )}
      <span className="text-lg font-bold" style={{ color: kit.primaryColor }}>
        <bdi>{kit.displayName}</bdi>
      </span>
    </div>
  );
}

export function BrandFooter({ kit, tone = "light" }: { kit: Pick<BrandKit, "contactLine" | "footerText">; tone?: "light" | "theme" }) {
  if (!kit.contactLine && !kit.footerText) return null;
  return (
    <div className={`flex flex-col gap-0.5 border-t px-4 py-3 text-xs ${tone === "theme" ? "text-muted-foreground" : "text-neutral-600"}`} data-testid="brand-footer">
      {kit.contactLine && (
        <span>
          <bdi>{kit.contactLine}</bdi>
        </span>
      )}
      {kit.footerText && (
        <span>
          <bdi>{kit.footerText}</bdi>
        </span>
      )}
    </div>
  );
}

export function BrandPreview({ kit }: { kit: BrandKit }) {
  const t = useTranslations("brandKit");
  return (
    <div className="flex flex-col gap-2" data-testid="brand-preview">
      <h2 className="text-sm font-semibold">{t("preview")}</h2>
      <div className="overflow-hidden rounded-lg border bg-white text-neutral-900">
        <BrandHeader kit={kit} />
        <div className="flex flex-col gap-2 px-4 py-6">
          <span className="text-sm font-semibold">{t("previewTitle")}</span>
          <span className="inline-block w-fit rounded px-2 py-1 text-xs font-semibold" style={{ background: kit.accentColor, color: readableOn(kit.accentColor) }}>
            {t("previewAccent")}
          </span>
        </div>
        <BrandFooter kit={kit} />
      </div>
      {kit.logoDark && (
        <div className="flex flex-col gap-1.5" data-testid="brand-preview-dark">
          <span className="text-xs text-muted-foreground">{t("previewDark")}</span>
          <div className="flex items-center gap-3 rounded-lg bg-neutral-900 px-4 py-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={logoUrl(kit.logoDark) ?? undefined} alt="" className="h-8 w-auto max-w-32 object-contain" />
            <span className="font-bold text-white">
              <bdi>{kit.displayName}</bdi>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
