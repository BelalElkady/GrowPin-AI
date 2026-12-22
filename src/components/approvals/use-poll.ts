"use client";

import { useEffect, useEffectEvent } from "react";

// Calls `read` every `everyMs` while `active`, and not while the page is hidden or offline.
export function usePoll(active: boolean, everyMs: number, read: () => void) {
  const tick = useEffectEvent(read);
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => {
      if (!document.hidden && navigator.onLine) tick();
    }, everyMs);
    return () => clearInterval(id);
  }, [active, everyMs]);
}
