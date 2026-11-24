import type { ReactNode } from "react";

// The top of every main page: the title, a line of help, and the page's main actions on the far
// side. One shape everywhere, so people always know where to look.
export function PageHeader({
  title,
  description,
  actions,
  titleTestId,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  titleTestId?: string;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 pb-1">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="text-2xl font-extrabold leading-tight ltr:tracking-tight sm:text-3xl" data-testid={titleTestId}>
          {title}
        </h1>
        {description && <p className="max-w-[65ch] text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
