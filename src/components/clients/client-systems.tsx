"use client";

import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState, useTransition } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link, useRouter } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";
import type { ErrorCode } from "@/lib/errors";
import { connectSystemAction, disconnectSystemAction, refreshSystemAction } from "@/lib/systems/actions";
import { isEmpty, type Money, type Provider, PROVIDERS, sumSlices, type SystemFigures } from "@/lib/systems/figures";
import type { ClientSystem } from "@/lib/systems/queries";

const ASK_EVERY_MS = 3_000;
// After two minutes it is a slow one, asked about less often.
const SLOW_AFTER_MS = 120_000;
const ASK_SLOWLY_MS = 15_000;
const STEPS = ["1", "2", "3", "4"] as const;
const SHOWN_PRODUCTS = 5;
const ERRORS = [
  "key_refused",
  "key_expired",
  "access_missing",
  "plan_excluded",
  "blocked_address",
  "unreachable",
  "timeout",
  "rate_limited",
  "bad_answer",
] as const;
const ODOO_FIELDS = ["address", "database", "login"] as const;
type SystemErrorKey = (typeof ERRORS)[number];
// Odoo asks for more than a key, so what to check is another list.
const ODOO_ERRORS = ["key_refused", "access_missing", "unreachable", "bad_answer"] as const;

// The client's CRM and ERP. Editors connect one with a key made there, see the totals it gives, replace the
// key and disconnect; viewers and support access see how it stands and the totals.
export function ClientSystems({ clientId, systems, canEdit }: { clientId: string; systems: ClientSystem[]; canEdit: boolean }) {
  const t = useTranslations("systems");
  const router = useRouter();
  const [form, setForm] = useState<Provider | null>(null);
  const [slow, setSlow] = useState(false);

  // The worker reads the system, so the page asks now and then whether it is done.
  const checking = systems.filter((s) => s.status === "checking").map((s) => s.id).join();
  useEffect(() => {
    if (!checking) return;
    const slowAt = Date.now() + SLOW_AFTER_MS;
    const ask = () => {
      const late = Date.now() > slowAt;
      if (late) setSlow(true);
      if (!document.hidden) router.refresh();
      timer = setTimeout(ask, late ? ASK_SLOWLY_MS : ASK_EVERY_MS);
    };
    let timer = setTimeout(ask, ASK_EVERY_MS);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [checking, router]);

  const free = PROVIDERS.filter((p) => !systems.some((s) => s.provider === p));
  return (
    <div className="flex flex-col gap-3" data-testid="client-systems-panel">
      <p className="text-sm text-muted-foreground">
        {t("intro")}{" "}
        <Link href="/privacy#systems" target="_blank" className="text-foreground underline underline-offset-4">
          {t("privacy")}
        </Link>
      </p>
      {systems.length === 0 && !canEdit && <p className="text-sm text-muted-foreground">{t("none")}</p>}
      {systems.map((s) => (
        <SystemCard key={s.id} system={s} canEdit={canEdit} slow={slow} onReplace={() => setForm(s.provider)} />
      ))}
      {canEdit && (
        <>
          {free.length > 0 && form === null && (
            <div className="flex flex-wrap gap-2">
              {free.map((p) => (
                <Button key={p} type="button" variant="outline" data-testid={`system-connect-${p}`} onClick={() => setForm(p)}>
                  {t("connect", { provider: t(`provider.${p}`) })}
                </Button>
              ))}
            </div>
          )}
          {form && <KeyForm key={form} clientId={clientId} provider={form} onClose={() => setForm(null)} />}
          <p className="text-sm text-muted-foreground">{t("files")}</p>
        </>
      )}
    </div>
  );
}

function SystemCard({ system: s, canEdit, slow, onReplace }: { system: ClientSystem; canEdit: boolean; slow: boolean; onReplace: () => void }) {
  const t = useTranslations("systems");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const format = useFormatter();
  const locale = useLocale() as Locale;
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();
  const provider = t(`provider.${s.provider}`);
  const reason = ERRORS.find((e) => e === s.error) as SystemErrorKey | undefined;
  const odooReason = s.provider === "odoo" ? ODOO_ERRORS.find((e) => e === reason) : undefined;
  // Plain days, not moments: they are shown as they are, whatever the reader's time zone.
  const day = (v: string) => format.dateTime(new Date(`${v.slice(0, 10)}T00:00:00Z`), { dateStyle: "medium", timeZone: "UTC" });

  function run(action: () => ReturnType<typeof refreshSystemAction>) {
    setError(null);
    startTransition(async () => {
      const res = await action();
      if (!res.ok) setError(res.error);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border p-4 text-sm" data-testid="system-item" data-provider={s.provider} data-status={s.status}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-semibold">{provider}</span>
        <Badge variant={s.status === "connected" ? "success" : s.status === "attention" ? "warning" : "secondary"}>{t(`status.${s.status}`)}</Badge>
        {canEdit && (
          <span className="flex flex-wrap items-center gap-2 sm:ms-auto">
            {s.status !== "checking" && (
              <Button type="button" size="sm" variant="outline" disabled={pending} data-testid="system-refresh" onClick={() => run(() => refreshSystemAction(locale, s.id))}>
                {t("refresh")}
              </Button>
            )}
            <Button type="button" size="sm" variant={s.status === "attention" ? "default" : "outline"} disabled={pending} data-testid="system-replace" onClick={onReplace}>
              {t("replace")}
            </Button>
            <Button type="button" size="sm" variant="outline" disabled={pending} data-testid="system-disconnect" onClick={() => setConfirming(true)}>
              {t("disconnect")}
            </Button>
          </span>
        )}
      </div>
      {error && (
        <p role="alert" className="text-destructive" data-testid="system-action-error">
          {error === "rate_limited" ? t("refreshSoon") : te(error)}
        </p>
      )}
      {s.status === "checking" && (
        <p role="status" className="text-muted-foreground">
          {t(slow ? "slow" : "checking")}
        </p>
      )}
      {s.status !== "checking" && reason && (
        <p className="text-foreground" data-testid="system-reason" data-reason={reason}>
          {s.status === "connected" && `${t("lastTry")} `}
          {odooReason ? t(`odooError.${odooReason}`) : t(`error.${reason}`)} {s.figures && t("oldFigures")}
        </p>
      )}
      {s.figures && <Totals figures={s.figures} canEdit={canEdit} />}
      {(s.readAt && s.figures) || s.keyExpiresOn ? (
        <p className="text-xs text-muted-foreground">
          {s.readAt && s.figures && t("readAt", { date: day(s.readAt), from: day(s.figures.from), to: day(s.figures.to) })}
          {s.readAt && s.figures && s.keyExpiresOn && " · "}
          {s.keyExpiresOn && t("keyExpires", { date: day(s.keyExpiresOn) })}
        </p>
      ) : null}
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("disconnect")}</DialogTitle>
            <DialogDescription>{t("disconnectConfirm", { provider })}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                {tc("cancel")}
              </Button>
            </DialogClose>
            <Button
              type="button"
              variant="destructive"
              disabled={pending}
              data-testid="system-disconnect-confirm"
              onClick={() => {
                setConfirming(false);
                run(() => disconnectSystemAction(locale, s.id));
              }}
            >
              {t("disconnect")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Totals({ figures: f, canEdit }: { figures: SystemFigures; canEdit: boolean }) {
  const t = useTranslations("systems");
  const format = useFormatter();
  const missing = (["access_missing", "not_offered"] as const)
    .map((reason) => ({ reason, parts: f.unavailable.filter((u) => u.reason === reason) }))
    .filter((m) => m.parts.length > 0)
    .map((m) => (
      <p key={m.reason} className="text-muted-foreground" data-testid="system-unavailable">
        {t(`unavailable.${m.reason}`, { provider: t(`provider.${f.provider}`), parts: format.list(m.parts.map((p) => t(`part.${p.part}`))) })}
      </p>
    ));
  if (isEmpty(f))
    return (
      <>
        <p data-testid="system-empty" className="text-foreground">
          {t("empty")}
        </p>
        {missing}
      </>
    );
  // The largest few of each currency: amounts in two currencies cannot be compared.
  const products = (f.products ?? []).filter((p, i, all) => all.slice(0, i).filter((x) => x.money[0]?.currency === p.money[0]?.currency).length < SHOWN_PRODUCTS);
  // Each currency on its own line: they are never added together.
  const amount = (m: Money) => {
    const value = format.number(m.value, { maximumFractionDigits: 0 });
    return m.currency === "?" ? t("currencyUnknown", { value }) : `${value} ${m.currency}`;
  };
  const money = (all: Money[], className = "text-muted-foreground") =>
    all.map((m) => (
      <span key={m.currency} className={`block ${className}`}>
        <bdi>{amount(m)}</bdi>
      </span>
    ));
  const open = sumSlices((f.open ?? []).map((o) => o.slice));
  const won = sumSlices((f.months ?? []).map((m) => m.won));
  const revenue = f.revenue && sumSlices(f.revenue.map((r) => ({ count: 0, money: r.money })));
  const tiles = [
    f.open && { key: "open", label: t("open"), big: format.number(open.count), more: money(open.money) },
    f.months && { key: "won", label: t("won"), big: format.number(won.count), more: money(won.money), hint: t("wonHint") },
    f.months && {
      key: "winRate",
      label: t("winRate"),
      big: f.winRate === null ? t("unknown") : format.number(f.winRate, { style: "percent", maximumFractionDigits: 1 }),
      more: f.closed > 0 ? <span className="block text-muted-foreground">{t("ofClosed", { n: f.closed })}</span> : null,
    },
    f.averageSale.length > 0 && { key: "average", label: t("average"), big: null, more: money(f.averageSale, "text-lg font-semibold") },
    f.cycleDays !== null && { key: "cycle", label: t("cycle"), big: t("days", { n: f.cycleDays }), more: null },
    revenue && {
      key: "revenue",
      label: t("revenue"),
      big: revenue.money.length ? null : t("noOrders"),
      more: money(revenue.money, "text-lg font-semibold"),
      hint: t("revenueHint"),
    },
  ].filter((x) => !!x);
  return (
    <>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="system-totals">
        {tiles.map((x) => (
          <div key={x.key} className="flex flex-col gap-0.5 rounded-lg bg-muted/50 p-3" data-testid={`system-${x.key}`}>
            <dt className="text-xs text-muted-foreground">{x.label}</dt>
            <dd>
              {x.big && <span className="text-lg font-semibold">{x.big}</span>}
              {x.more}
              {"hint" in x && x.hint && <span className="block text-xs text-muted-foreground">{x.hint}</span>}
            </dd>
          </div>
        ))}
      </dl>
      {products.length > 0 && (
        <div className="flex flex-col gap-1" data-testid="system-products">
          <h4 className="text-xs text-muted-foreground">{t("products")}</h4>
          <ol className="flex flex-col gap-1">
            {products.map((p, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-x-4">
                <bdi className="min-w-0 break-words">{p.name}</bdi>
                <span className="text-end">{money(p.money)}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {missing}
      {!!f.undated && <p data-testid="system-undated">{t("undated", { n: f.undated })}</p>}
      {f.incomplete && <p>{t("incomplete")}</p>}
      {f.fewDeals && <p className="text-muted-foreground">{t("few")}</p>}
      {canEdit && <p>{t(f.provider === "odoo" ? "lookOdoo" : "look")}</p>}
    </>
  );
}

// The key is read from the field when it is sent and never kept in the page's state.
function KeyForm({ clientId, provider, onClose }: { clientId: string; provider: Provider; onClose: () => void }) {
  const t = useTranslations("systems");
  const te = useTranslations("errors");
  const tc = useTranslations("common");
  const locale = useLocale() as Locale;
  const router = useRouter();
  const field = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  function save(e: React.FormEvent) {
    e.preventDefault();
    const key = field.current?.value ?? "";
    const form = new FormData(e.currentTarget as HTMLFormElement);
    const of = (name: string) => String(form.get(name) ?? "");
    const odoo = provider === "odoo" ? { address: of("address"), database: of("database"), login: of("login"), expiresOn: of("expiresOn") } : undefined;
    setError(null);
    startTransition(async () => {
      const res = await connectSystemAction(locale, { clientId, provider, key, odoo });
      if (!res.ok) return setError(res.error);
      onClose();
      router.refresh();
    });
  }

  return (
    <div className="grid gap-6 rounded-xl border p-4 text-sm lg:grid-cols-2" data-testid="system-form">
      <div className="flex flex-col gap-2">
        <h4 className="font-semibold">{t("stepsTitle")}</h4>
        <ol className="flex list-decimal flex-col gap-2 ps-5 text-muted-foreground">
          {STEPS.map((n) => (
            <li key={n}>{t(`steps.${provider}.${n}`)}</li>
          ))}
        </ol>
        {provider === "odoo" && (
          <>
            <p className="text-muted-foreground">{t("odooPaid")}</p>
            <p data-testid="system-odoo-warning">{t("odooWrites")}</p>
          </>
        )}
      </div>
      <form className="flex flex-col gap-3" onSubmit={save}>
        {provider === "odoo" &&
          ODOO_FIELDS.map((f) => (
            <div key={f} className="flex flex-col gap-1.5">
              <Label htmlFor={`system-${f}`}>{t(`odoo.${f}`)}</Label>
              <Input id={`system-${f}`} name={f} dir="ltr" autoComplete="off" spellCheck={false} required maxLength={f === "address" ? 2048 : 200} aria-describedby={`system-${f}-hint`} data-testid={`system-${f}`} />
              <p id={`system-${f}-hint`} className="text-xs text-muted-foreground">
                {t(`odoo.${f}Hint`)}
              </p>
            </div>
          ))}
        <Label htmlFor="systemKey">{t(provider === "odoo" ? "odoo.key" : "key")}</Label>
        <Input
          id="systemKey"
          ref={field}
          type="password"
          autoComplete="off"
          dir="ltr"
          required
          aria-describedby="systemKeyHint"
          aria-invalid={error === "invalid_input"}
          data-testid="system-key"
        />
        <p id="systemKeyHint" className="text-xs text-muted-foreground">
          {t("keyHint")}
        </p>
        {provider === "odoo" && (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="system-expiresOn">{t("odoo.expiresOn")}</Label>
            <Input id="system-expiresOn" name="expiresOn" type="date" aria-describedby="system-expiresOn-hint" data-testid="system-expiresOn" />
            <p id="system-expiresOn-hint" className="text-xs text-muted-foreground">
              {t("odoo.expiresOnHint")}
            </p>
          </div>
        )}
        {error && (
          <p role="alert" className="text-destructive" data-testid="system-form-error">
            {error === "invalid_input" ? t(provider === "odoo" ? "odoo.invalid" : "keyInvalid") : te(error)}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending} data-testid="system-save">
            {t("save")}
          </Button>
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
            {tc("cancel")}
          </Button>
        </div>
      </form>
    </div>
  );
}
