"use client";

import { ErrorState } from "@/components/app-shell/error-state";

// Inside the agency's shell, so the side menu stays usable.
export default function PageError({ retry }: { error: unknown; retry: () => void }) {
  return <ErrorState retry={retry} homeHref="/app" />;
}
