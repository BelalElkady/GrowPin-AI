import type { ReactNode } from "react";

// The top of every main page: a small label, the title, a line of help, and the page's main actions on
// the far side. One shape everywhere, so people always know where to look.
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  titleTestId,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  titleTestId?: string;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 pb-1">
      <div className="flex min-w-0 flex-col gap-1.5">
        {eyebrow && <p className="eyebrow" data-testid="page-eyebrow">{eyebrow}</p>}
        <h1 className="text-3xl leading-tight font-bold wrap-anywhere md:text-4xl" data-testid={titleTestId}>
          {title}
        </h1>
        {description && <div className="max-w-[65ch] text-sm text-muted-foreground">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
