import type { MetaPlatform } from "@/lib/meta/oauth";
import type { Deps, RunRow } from "./types";

export async function savedPlanAccounts(...args: [Deps["store"], string]): Promise<string> {
  void args;
  return "";
}

export async function checkPlanAccounts(
  ...args: [Pick<Deps, "store" | "callModel" | "accountReader">, RunRow]
): Promise<{ state: "done"; block: string; accounts: MetaPlatform[] | null } | { state: "busy" }> {
  void args;
  return { state: "done", block: "", accounts: null };
}
