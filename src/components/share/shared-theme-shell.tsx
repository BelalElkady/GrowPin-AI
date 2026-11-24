"use client";

import { MoonIcon, SunIcon } from "lucide-react";
import { useSyncExternalStore } from "react";
import { resolveSharedTheme, SHARED_THEME_KEY, type SharedTheme } from "@/lib/share/theme";

const EVENT = "gp-shared-theme-change";

function subscribe(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

function read(): SharedTheme {
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(SHARED_THEME_KEY);
  } catch {
    // Storage can be blocked; the device setting decides then.
  }
  return resolveSharedTheme(stored, window.matchMedia("(prefers-color-scheme: dark)").matches);
}

// The client's page: light for the server (and the PDF), then the visitor's own choice. It is
// separate from the agency app's theme, which a client never sees.
export function SharedThemeShell({ label, testId, children }: { label: string; testId?: string; children: React.ReactNode }) {
  const theme = useSyncExternalStore(subscribe, read, () => "light" as SharedTheme);
  const next: SharedTheme = theme === "dark" ? "light" : "dark";
  return (
    <div className={`${theme} relative min-h-screen bg-background text-foreground`} data-testid={testId} data-theme={theme}>
      <button
        type="button"
        className="absolute end-4 top-3 z-20 inline-flex size-9 items-center justify-center rounded-md border border-neutral-300 bg-white text-neutral-900 shadow-sm hover:bg-neutral-100 print:hidden"
        aria-label={label}
        data-testid="shared-theme-toggle"
        onClick={() => {
          try {
            window.localStorage.setItem(SHARED_THEME_KEY, next);
          } catch {
            // Not saved, but the page still switches for this visit.
          }
          window.dispatchEvent(new Event(EVENT));
        }}
      >
        {theme === "dark" ? <SunIcon className="size-4" /> : <MoonIcon className="size-4" />}
      </button>
      {children}
    </div>
  );
}
