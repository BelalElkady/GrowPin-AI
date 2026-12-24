import type { MetaPlatform } from "@/lib/meta/oauth";
import type { AccountFigure } from "@/lib/reports/account-check";

export function accountFigures(...args: [MetaPlatform, Record<string, unknown> | null, Record<string, number | null> | null]): AccountFigure[] {
  void args;
  return [];
}
