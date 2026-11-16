import { isHttpUrl } from "@/lib/clients/schema";

export function WebsiteLink({ website }: { website: string | null }) {
  if (!website) return <span className="text-muted-foreground">-</span>;
  if (!isHttpUrl(website)) return <span dir="ltr">{website}</span>;
  return (
    <a
      href={website}
      target="_blank"
      rel="noopener noreferrer"
      dir="ltr"
      className="underline underline-offset-4"
    >
      {website}
    </a>
  );
}
