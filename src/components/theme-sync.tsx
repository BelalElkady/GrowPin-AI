"use client";

import { useTheme } from "next-themes";
import { useEffect } from "react";

const FLAG = "gp-theme-synced";

// Applies the stored theme once per browser session so a choice made on
// another device follows the user, without fighting a later manual toggle.
export function ThemeSync({ preferred }: { preferred: "dark" | "light" }) {
  const { setTheme } = useTheme();
  useEffect(() => {
    try {
      if (sessionStorage.getItem(FLAG)) return;
      sessionStorage.setItem(FLAG, "1");
    } catch {
      return;
    }
    setTheme(preferred);
  }, [preferred, setTheme]);
  return null;
}
