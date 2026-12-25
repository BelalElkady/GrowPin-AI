import type { ReactNode } from "react";
import { MARK } from "@/components/brand/growpin-shapes";

// The card every sign-in page's form sits in: the symbol, the title, the form, and a strip at the bottom.
export function AuthCard({ title, subtitle, footer, children }: { title: ReactNode; subtitle?: ReactNode; footer?: ReactNode; children?: ReactNode }) {
  return (
    <div className="rise overflow-hidden rounded-2xl border bg-card shadow-lift" data-testid="auth-card">
      <div className="flex flex-col gap-6 px-6 py-8 sm:px-10">
        <div className="flex flex-col items-center gap-1.5 text-center">
          <span aria-hidden className="mb-3 grid size-11 place-items-center rounded-lg bg-primary text-primary-foreground">
            <svg viewBox={MARK.viewBox} fill="currentColor" className="w-7">
              {MARK.paths.map((d) => <path key={d} d={d} />)}
            </svg>
          </span>
          <h1 className="text-2xl font-bold">{title}</h1>
          {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
        </div>
        {children}
      </div>
      {footer && <div className="border-t bg-muted/50 px-6 py-4 text-center text-sm text-muted-foreground">{footer}</div>}
    </div>
  );
}
