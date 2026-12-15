import { getTranslations, setRequestLocale } from "next-intl/server";
import { resolveLocale } from "@/lib/auth/resolve-locale";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const STATUSES = ["pending", "done", "invalid"] as const;
type Status = (typeof STATUSES)[number] | "unknown";

// Where Meta sends someone who asked for their data to be deleted: the status of that request.
// Public (no session), and it shows nothing but the status.
export default async function MetaDeletionPage({ params }: { params: Promise<{ locale: string; code: string }> }) {
  const { locale: rawLocale, code } = await params;
  const locale = resolveLocale(rawLocale);
  setRequestLocale(locale);
  const t = await getTranslations("metaDeletion");

  let status: Status = "unknown";
  // Codes are 12 hex characters (request_meta_deletion); anything else is not looked up.
  if (/^[0-9a-f]{12}$/.test(code)) {
    const supabase = await createSupabaseServerClient();
    const { data } = await supabase.rpc("meta_deletion_status", { _code: code });
    if (STATUSES.includes(data as (typeof STATUSES)[number])) status = data as Status;
  }

  return (
    <main className="flex min-h-screen items-center justify-center p-6" data-testid="meta-deletion" data-status={status}>
      <div className="flex max-w-md flex-col gap-2 text-center">
        <h1 className="text-xl font-semibold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">{t(status)}</p>
      </div>
    </main>
  );
}
