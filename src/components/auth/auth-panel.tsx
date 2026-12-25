"use client";

import { CompassIcon, FileCheck2Icon, MegaphoneIcon, PenLineIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { OutlineMark } from "@/components/brand/growpin-graphics";
import { GrowPinLogo } from "@/components/brand/growpin-logo";
import { Link, usePathname } from "@/i18n/navigation";

const TILES = [
  { k: "strategy", icon: CompassIcon, bar: "bg-chart-2" },
  { k: "ads", icon: MegaphoneIcon, bar: "bg-chart-4" },
  { k: "content", icon: PenLineIcon, bar: "bg-chart-5" },
  { k: "reports", icon: FileCheck2Icon, bar: "bg-chart-3" },
] as const;

// The side of the sign-in pages that says what GrowPin is. Dark in both themes; wide screens only.
export function AuthPanel() {
  const t = useTranslations("auth.panel");
  const mode = usePathname() === "/sign-up" ? "signUp" : "signIn";
  return (
    <aside className="dark relative isolate hidden flex-col justify-between overflow-hidden bg-card p-12 text-foreground lg:flex" data-testid="auth-panel">
      <div aria-hidden className="absolute inset-0 -z-10 grid-paper" />
      <OutlineMark className="absolute -bottom-20 -end-28 -z-10 w-[34rem] text-primary/20" />
      <Link href="/" className="self-start">
        <GrowPinLogo className="h-8" />
      </Link>
      <div className="py-12">
        <p className="eyebrow">{t(`${mode}.label`)}</p>
        <p className="mt-4 font-heading text-5xl leading-[1.02] font-bold text-balance ltr:tracking-tight rtl:leading-[1.25] xl:text-6xl">
          <span className="block">{t(`${mode}.line1`)}</span>
          <span className="block">{t(`${mode}.line2`)}</span>
          <span className="block text-primary">{t(`${mode}.line3`)}</span>
        </p>
        <ul className="mt-10 grid max-w-lg grid-cols-4 gap-2">
          {TILES.map(({ k, icon: Icon, bar }) => (
            <li key={k} className="flex flex-col gap-3 rounded-lg bg-muted/70 p-3">
              <Icon className="size-4 text-muted-foreground" aria-hidden />
              <span className="text-sm font-semibold">{t(`tiles.${k}`)}</span>
              <span aria-hidden className={`h-1 w-8 rounded-full ${bar}`} />
            </li>
          ))}
        </ul>
      </div>
      <p className="font-mono rtl:font-sans text-xs text-muted-foreground">{t("foot")}</p>
    </aside>
  );
}
