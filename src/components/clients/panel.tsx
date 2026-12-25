import { Link } from "@/i18n/navigation";

export function Panel({
  testId,
  title,
  body,
  backHref,
  backLabel,
}: {
  testId: string;
  title: string;
  body: string;
  backHref: string;
  backLabel: string;
}) {
  return (
    <div
      data-testid={testId}
      className="flex flex-col items-center gap-4 p-8 text-center"
    >
      <h1 className="text-2xl font-bold">{title}</h1>
      <p className="max-w-md text-sm text-muted-foreground">{body}</p>
      <Link
        href={backHref}
        className="font-medium text-foreground underline dark:text-primary underline-offset-4"
      >
        {backLabel}
      </Link>
    </div>
  );
}
