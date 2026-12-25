"use client";

import { CheckCircle2Icon, ImageIcon, UploadIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { BrandPreview } from "@/components/brand/brand-preview";
import { ResetBrandKit } from "@/components/brand/reset-brand-kit";
import { SetupNav } from "@/components/projects/setup/setup-nav";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import { saveBrandKitAction, saveProjectBrandKitAction } from "@/lib/brand/actions";
import { BRAND_PRESETS, parseHex } from "@/lib/brand/colors";
import { logoUrl } from "@/lib/brand/logo-url";
import type { BrandKit } from "@/lib/brand/queries";
import type { ErrorCode } from "@/lib/errors";
import { saveSetupStepAction } from "@/lib/projects/actions";
import { nextStep, previousStep, setupHref } from "@/lib/projects/setup";
import { cn } from "@/lib/utils";

export type BrandDefaults = {
  displayName: string;
  primaryColor: string;
  accentColor: string;
  contactLine: string;
  footerText: string;
  logoLight: string | null;
  logoDark: string | null;
};

const MAX_LOGO_BYTES = 512 * 1024;

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-xl border bg-card p-5">
      <div className="flex flex-col gap-0.5">
        <h2 className="text-base font-semibold">{title}</h2>
        {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

// A colour: a swatch to pick with, the hex value to type or paste, and quick colours to start from.
function ColorField({ id, label, value, onChange, testKey }: { id: string; label: string; value: string; onChange: (v: string) => void; testKey: string }) {
  const t = useTranslations("brandKit");
  const valid = parseHex(value);
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={label}
          value={valid ?? "#000000"}
          onChange={(e) => onChange(e.target.value)}
          className="size-10 shrink-0 cursor-pointer overflow-hidden rounded-lg border bg-transparent p-0 [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-0"
        />
        <Input
          id={id}
          name={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          maxLength={7}
          spellCheck={false}
          autoComplete="off"
          dir="ltr"
          aria-invalid={!valid}
          className="font-mono"
        />
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label={t("presets")}>
        {BRAND_PRESETS.map((c) => (
          <button
            key={c}
            type="button"
            data-testid={`preset-${testKey}-${c.slice(1)}`}
            aria-label={c}
            aria-pressed={valid === c}
            onClick={() => onChange(c)}
            className={cn("size-6 rounded-full ring-1 ring-border transition-transform hover:scale-110", valid === c && "ring-2 ring-foreground")}
            style={{ background: c }}
          />
        ))}
      </div>
      {!valid && (
        <p role="alert" className="text-xs text-destructive" data-testid={`color-error-${testKey}`}>
          {t("hexHint")}
        </p>
      )}
    </div>
  );
}

// A logo: how it looks on its background, a button to choose a file, and a way to take it off.
function LogoField({
  name,
  label,
  hint,
  current,
  onChange,
}: {
  name: "Light" | "Dark";
  label: string;
  hint: string;
  current: string | null;
  onChange: (shown: string | null) => void;
}) {
  const t = useTranslations("brandKit");
  const [file, setFile] = useState<{ name: string; url: string } | null>(null);
  const [removed, setRemoved] = useState(false);
  const [tooBig, setTooBig] = useState(false);
  const key = name.toLowerCase();
  const shown = removed ? null : file ? file.url : current;
  const url = logoUrl(shown);
  return (
    <div className="flex items-center gap-4">
      <div
        className={cn("grid size-20 shrink-0 place-items-center overflow-hidden rounded-lg border", name === "Dark" ? "bg-neutral-900" : "bg-white")}
        aria-hidden
      >
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={url} alt="" className="max-h-16 max-w-16 object-contain" />
        ) : (
          <ImageIcon className="size-6 text-neutral-400" />
        )}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs text-muted-foreground">{hint}</span>
        <div className="flex flex-wrap items-center gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors hover:bg-muted has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
            <UploadIcon className="size-4" aria-hidden />
            {url ? t("replaceLogo") : t("uploadLogo")}
            <input
              id={`logo${name}`}
              name={`logo${name}`}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              data-testid={`logo-input-${key}`}
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                setTooBig(false);
                if (f && f.size > MAX_LOGO_BYTES) {
                  e.target.value = "";
                  setTooBig(true);
                  return;
                }
                if (file) URL.revokeObjectURL(file.url);
                if (f) {
                  const u = URL.createObjectURL(f);
                  setFile({ name: f.name, url: u });
                  setRemoved(false);
                  onChange(u);
                } else {
                  setFile(null);
                  onChange(removed ? null : current);
                }
              }}
            />
          </label>
          {current && (
            <label className="flex cursor-pointer items-center gap-1.5 text-sm text-muted-foreground">
              <input
                type="checkbox"
                name={`removeLogo${name}`}
                value="1"
                checked={removed}
                data-testid={`logo-remove-${key}`}
                onChange={(e) => {
                  setRemoved(e.target.checked);
                  onChange(e.target.checked ? null : file ? file.url : current);
                }}
              />
              {t("removeLogo")}
            </label>
          )}
        </div>
        {file && (
          <span className="truncate text-xs text-muted-foreground" data-testid={`logo-file-${key}`} dir="ltr">
            {t("chosenFile", { name: file.name })}
          </span>
        )}
        {removed && <span className="text-xs text-amber-800 dark:text-amber-300">{t("willRemove")}</span>}
        {tooBig && (
          <span role="alert" className="text-xs text-destructive" data-testid={`logo-toobig-${key}`}>
            {t("logoTooBig")}
          </span>
        )}
      </div>
    </div>
  );
}

// The brand kit: the form first, and beside it a preview that follows every change. It is the agency's,
// or with `project` that project's own, on its page or as a step of its setup.
type BrandFormProps = {
  agencyId: string;
  defaults: BrandDefaults;
  // hasKit: the defaults are a saved kit, the project's or its agency's. own: they are the project's.
  // canReset: they are, and its agency has one to go back to.
  project?: { clientId: string; hasKit: boolean; own: boolean; canReset: boolean; setup: boolean };
};

export function BrandForm(props: BrandFormProps) {
  const own = props.project?.own ?? false;
  // Back on the agency's kit, the form starts again from it. Saving does not start it again.
  const [seen, setSeen] = useState({ own, resets: 0 });
  if (own !== seen.own) setSeen({ own, resets: seen.resets + (own ? 0 : 1) });
  return <BrandFields key={seen.resets} {...props} />;
}

function BrandFields({ agencyId, defaults, project }: BrandFormProps) {
  const t = useTranslations("brandKit");
  const ts = useTranslations("projects.setup");
  const router = useRouter();
  const te = useTranslations("errors");
  const locale = useLocale() as Locale;
  const [error, setError] = useState<ErrorCode | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(defaults.displayName);
  const [primary, setPrimary] = useState(defaults.primaryColor);
  const [accent, setAccent] = useState(defaults.accentColor);
  const [contact, setContact] = useState(defaults.contactLine);
  const [footer, setFooter] = useState(defaults.footerText);
  const [logoLight, setLogoLight] = useState<string | null>(defaults.logoLight);
  const [logoDark, setLogoDark] = useState<string | null>(defaults.logoDark);

  const kit: BrandKit = {
    displayName: name.trim() || defaults.displayName,
    primaryColor: parseHex(primary) ?? defaults.primaryColor,
    accentColor: parseHex(accent) ?? defaults.accentColor,
    contactLine: contact,
    footerText: footer,
    logoLight,
    logoDark,
  };
  // Left as it is, a project goes on using its agency's kit, and later changes to that reach it too.
  const unchanged =
    name === defaults.displayName &&
    primary === defaults.primaryColor &&
    accent === defaults.accentColor &&
    contact === defaults.contactLine &&
    footer === defaults.footerText &&
    logoLight === defaults.logoLight &&
    logoDark === defaults.logoDark;
  const colorsOk = parseHex(primary) !== null && parseHex(accent) !== null;

  return (
    <div className={cn("grid items-start gap-8", project?.setup ? "lg:grid-cols-[minmax(0,1fr)_minmax(0,18rem)]" : "lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]")}>
      <form
        className="flex flex-col gap-5"
        data-testid="brand-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!colorsOk) return;
          const form = new FormData(e.currentTarget);
          form.set("primaryColor", parseHex(primary)!);
          form.set("accentColor", parseHex(accent)!);
          setError(null);
          setSaved(false);
          startTransition(async () => {
            if (!(project?.setup && project.hasKit && unchanged)) {
              const res = project ? await saveProjectBrandKitAction(locale, project.clientId, form) : await saveBrandKitAction(locale, agencyId, form);
              if (!res.ok) return setError(res.error);
            }
            if (!project?.setup) return setSaved(true);
            const step = await saveSetupStepAction(locale, project.clientId, "brand", { details: null, facts: [] });
            if (step.ok) router.push(setupHref(agencyId, project.clientId, nextStep("brand")!));
            else setError(step.error);
          });
        }}
      >
        {project?.canReset && <ResetBrandKit clientId={project.clientId} disabled={pending} />}
        <Section title={t("sectionIdentity")} hint={t("sectionIdentityHint")}>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="displayName">{t("name")}</Label>
            <Input id="displayName" name="displayName" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <ColorField id="primaryColor" label={t("primary")} value={primary} onChange={setPrimary} testKey="primary" />
            <ColorField id="accentColor" label={t("accent")} value={accent} onChange={setAccent} testKey="accent" />
          </div>
        </Section>

        <Section title={t("sectionLogos")} hint={t("logoHelp")}>
          <LogoField name="Light" label={t("logoLight")} hint={t("logoLightHint")} current={defaults.logoLight} onChange={setLogoLight} />
          <div className="border-t border-dashed" />
          <LogoField name="Dark" label={t("logoDark")} hint={t("logoDarkHint")} current={defaults.logoDark} onChange={setLogoDark} />
        </Section>

        <Section title={t("sectionDetails")} hint={t("sectionDetailsHint")}>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="contactLine">{t("contact")}</Label>
            <Input id="contactLine" name="contactLine" maxLength={200} value={contact} onChange={(e) => setContact(e.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="footerText">{t("footer")}</Label>
            <Input id="footerText" name="footerText" maxLength={300} value={footer} onChange={(e) => setFooter(e.target.value)} />
          </div>
        </Section>

        {project?.setup ? (
          <SetupNav
            back={setupHref(agencyId, project.clientId, previousStep("brand")!)}
            label={ts("next")}
            pending={pending}
            disabled={!colorsOk}
            error={error && te(error)}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            <Button type="submit" disabled={pending || !colorsOk} data-testid="brand-save">
              {t("save")}
            </Button>
            {error && (
              <p role="alert" className="text-sm text-destructive" data-testid="brand-error">
                {te(error)}
              </p>
            )}
            {saved && (
              <p role="status" className="flex items-center gap-1.5 text-sm text-emerald-600 dark:text-emerald-400" data-testid="brand-saved">
                <CheckCircle2Icon className="size-4" aria-hidden />
                {t("saved")}
              </p>
            )}
          </div>
        )}
      </form>
      <div className="lg:sticky lg:top-6">
        <BrandPreview kit={kit} />
      </div>
    </div>
  );
}
