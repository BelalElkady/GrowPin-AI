import { redirect } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { UserMenu } from "@/components/app-shell/user-menu";
import { NewAgencyForm } from "@/components/agency/new-agency-form";
import { getMyAgencies } from "@/lib/agency/queries";
import { requireUser } from "@/lib/auth/require-user";
import { resolveLocale } from "@/lib/auth/resolve-locale";

const COUNTRIES = ["EG", "SA", "AE", "KW", "QA", "BH", "OM", "JO", "US", "GB"];

export default async function NewAgencyPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const locale = resolveLocale((await params).locale);
  setRequestLocale(locale);
  const { user, supabase } = await requireUser(locale, "/app/new-agency");
  // Each person can own one agency.
  const owned = (await getMyAgencies()).find((a) => a.role === "owner");
  if (owned) redirect(`/${locale}/app/${owned.id}`);
  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name")
    .eq("id", user.id)
    .maybeSingle();
  const t = await getTranslations("onboarding");
  const names = new Intl.DisplayNames([locale], { type: "region" });
  const countries = COUNTRIES.map((code) => ({
    code,
    label: names.of(code) ?? code,
  }));
  return (
    <main className="flex flex-1 flex-col p-6">
      <div className="w-56 self-start">
        <UserMenu name={profile?.full_name ?? ""} email={user.email ?? ""} />
      </div>
      <div className="flex flex-1 items-center justify-center">
        <div className="flex w-full max-w-md flex-col gap-6">
          <div className="flex flex-col gap-1">
            <h1 className="text-2xl font-extrabold ltr:tracking-tight sm:text-3xl">{t("title")}</h1>
            <p className="text-sm text-muted-foreground">{t("subtitle")}</p>
          </div>
          <NewAgencyForm countries={countries} />
        </div>
      </div>
    </main>
  );
}
