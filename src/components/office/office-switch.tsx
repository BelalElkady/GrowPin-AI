"use client";

import { Building2Icon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";

const KEY = "growpin:office";
const MOTION = "(prefers-reduced-motion: reduce)";
const listeners = new Set<() => void>();
let webgl: boolean | null = null;

function drawsIn3d(): boolean {
  if (webgl === null) {
    const context = document.createElement("canvas").getContext("webgl2");
    webgl = context !== null;
    // Browsers allow only a few at a time.
    context?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return webgl;
}
const able = () => !window.matchMedia(MOTION).matches && drawsIn3d();
const wanted = () => {
  try {
    return localStorage.getItem(KEY) === "open";
  } catch {
    return false; // storage is blocked: the office opens for this page only
  }
};
let here: boolean | null = null;

function subscribe(changed: () => void) {
  const motion = window.matchMedia(MOTION);
  listeners.add(changed);
  motion.addEventListener("change", changed);
  return () => {
    listeners.delete(changed);
    motion.removeEventListener("change", changed);
  };
}

// Whether the office is open on this device (remembered) and whether the device can show it at all:
// someone who asked for less motion, or whose device has no 3D, keeps the ordinary page.
export function useOfficeOpen() {
  const can = useSyncExternalStore(subscribe, able, () => false);
  const open = useSyncExternalStore(subscribe, () => able() && (here ?? wanted()), () => false);
  const setOpen = (value: boolean) => {
    here = value;
    try {
      localStorage.setItem(KEY, value ? "open" : "closed");
    } catch {}
    listeners.forEach((f) => f());
  };
  return { able: can, open, setOpen };
}

export function OfficeSwitch({ open, onChange, close }: { open: boolean; onChange: (open: boolean) => void; close: string }) {
  const t = useTranslations("office");
  return (
    <Button type="button" variant="outline" data-testid="office-switch" onClick={() => onChange(!open)}>
      {open ? <XIcon aria-hidden /> : <Building2Icon aria-hidden />}
      {open ? close : t("open")}
    </Button>
  );
}
