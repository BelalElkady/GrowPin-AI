"use client";

import { ErrorState } from "@/components/app-shell/error-state";

// Any page without an error page of its own.
export default function PageError({ retry }: { error: unknown; retry: () => void }) {
  return <ErrorState retry={retry} homeHref="/" />;
}
