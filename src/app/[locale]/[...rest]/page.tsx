import { notFound } from "next/navigation";

// Any address without a page of its own: without this, Next.js shows its own page, in English only.
// Never stored, or every mistyped address would leave a file on the server.
export const dynamic = "force-dynamic";

export default function UnknownPage() {
  notFound();
}
