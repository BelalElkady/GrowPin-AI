export type SharedTheme = "light" | "dark";

export const SHARED_THEME_KEY = "gp-shared-theme";

// Which look a client sees on a shared report: what they picked before, else their device's
// setting, and light when nothing says otherwise (the server always renders light).
export function resolveSharedTheme(stored: string | null, prefersDark: boolean): SharedTheme {
  if (stored === "light" || stored === "dark") return stored;
  return prefersDark ? "dark" : "light";
}
