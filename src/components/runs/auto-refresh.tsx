"use client";

import { useEffect } from "react";
import { useRouter } from "@/i18n/navigation";

// Re-renders the server page every few seconds while the run is still moving.
export function AutoRefresh({ active, everyMs = 5000 }: { active: boolean; everyMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => router.refresh(), everyMs);
    return () => clearInterval(id);
  }, [active, everyMs, router]);
  return null;
}
