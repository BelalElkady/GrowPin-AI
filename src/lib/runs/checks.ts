import type { MetaPlatform } from "@/lib/meta/oauth";

// The steps in which a client's connected account is read. A calendar reads its channel's account in
// `check:account`; a plan reads every connected account, one step each. No imports that weigh anything:
// the browser uses this too.
export const CHECK_STEP = "check:account";
// The order the accounts are shown in, everywhere.
export const CHECK_PLATFORMS = ["instagram", "facebook"] as const satisfies readonly MetaPlatform[];
export const isCheckStep = (key: string): boolean => key.startsWith("check:");
export const planCheckKey = (platform: MetaPlatform) => `check:${platform}` as const;
export const checkPlatform = (key: string): MetaPlatform | undefined => CHECK_PLATFORMS.find((p) => planCheckKey(p) === key);
