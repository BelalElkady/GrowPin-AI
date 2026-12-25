import { useFormatter, useLocale, useTranslations } from "next-intl";
import { priceFor, type EffectiveStatus } from "@/lib/billing/state";
import { CONTACT_EMAIL } from "@/lib/privacy/policy";
import type { AgencySubscription, PlanOffer } from "@/lib/billing/queries";
import { effectiveStatus } from "@/lib/billing/state";

export function SubscriptionCard({ sub }: { sub: AgencySubscription }) {
  const t = useTranslations("plans.subscription");
  const format = useFormatter();
  const status: EffectiveStatus = effectiveStatus(sub);
  const date = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "long" });
  const graceEnd = sub.graceEndsAt ?? new Date(new Date(sub.currentPeriodEnd).getTime() + 7 * 86_400_000).toISOString();
  return (
    <section className="flex flex-col gap-2 rounded-lg border p-4" data-testid="subscription-card" data-status={status}>
      <h2 className="text-lg font-semibold">{t("title")}</h2>
      <p className="text-sm" data-testid="subscription-status">
        {t(`status.${status}`)}
      </p>
      {status === "active" || status === "trialing" ? (
        <p className="text-sm text-muted-foreground">{t("renews", { date: date(sub.currentPeriodEnd) })}</p>
      ) : null}
      {status === "canceling" && <p className="text-sm text-muted-foreground">{t("endsOn", { date: date(sub.currentPeriodEnd) })}</p>}
      {status === "past_due" && (
        <p className="text-sm text-destructive" role="alert" data-testid="subscription-past-due">
          {t("pastDue", { date: date(graceEnd) })}
        </p>
      )}
      {status === "ended" && <p className="text-sm text-destructive">{t("ended")}</p>}
    </section>
  );
}

// Paying online comes with the payment provider; until then a plan change is arranged with us. The
// address is shown in full, for people whose browser opens no mail program.
export function PlanContact({ agencyName }: { agencyName: string }) {
  const t = useTranslations("plans");
  const href = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(t("contactSubject", { agency: agencyName }))}`;
  return (
    <p className="max-w-xl rounded-lg border p-3 text-sm" data-testid="plan-contact">
      {t.rich("contact", {
        email: CONTACT_EMAIL,
        link: (chunks) => (
          <a href={href} dir="ltr" className="font-medium underline underline-offset-4" data-testid="plan-contact-link">
            {chunks}
          </a>
        ),
      })}
    </p>
  );
}

// The plans on offer with their list prices.
export function PlanOffers({ offers, currentKey }: { offers: PlanOffer[]; currentKey: string | null }) {
  const t = useTranslations("plans.offers");
  const locale = useLocale();
  const format = useFormatter();
  if (!offers.length) return null;
  return (
    <section className="flex flex-col gap-3" data-testid="plan-offers">
      <h2 className="text-lg font-semibold">{t("title")}</h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {offers.map((o) => {
          const price = priceFor(locale, { usd: o.usd, egp: o.egp });
          return (
            <li key={o.key} className="flex flex-col gap-2 rounded-lg border p-4" data-testid={`offer-${o.key}`} data-current={o.key === currentKey}>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{locale === "ar" ? o.nameAr : o.nameEn}</span>
                {o.key === currentKey && <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">{t("current")}</span>}
              </div>
              {price && (
                <p className="text-2xl font-bold" dir="ltr" data-testid={`offer-price-${o.key}`}>
                  {format.number(price.amount, { style: "currency", currency: price.currency, maximumFractionDigits: 2 })}
                  <span className="text-sm font-normal text-muted-foreground"> {t("perMonth")}</span>
                </p>
              )}
              <ul className="text-sm text-muted-foreground">
                <li>{t("runs", { count: o.runs })}</li>
                <li>{t("clients", { count: o.clients })}</li>
                <li>{t("seats", { count: o.seats })}</li>
              </ul>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
