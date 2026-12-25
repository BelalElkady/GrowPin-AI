"use client";

import { ErrorState } from "@/components/app-shell/error-state";

// A client reads this page: light like the report, and nothing leads to GrowPin.
export default function PageError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="light flex min-h-screen bg-background text-foreground">
      <ErrorState retry={retry} />
    </div>
  );
}
