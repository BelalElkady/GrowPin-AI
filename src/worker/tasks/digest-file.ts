import { task } from "@trigger.dev/sdk";
import { digestSource } from "../core/digest";
import { callModel, workerStore } from "./deps";

export const digestFile = task({
  id: "digest-file",
  retry: { maxAttempts: 3, factor: 2, minTimeoutInMs: 5_000, maxTimeoutInMs: 60_000 },
  maxDuration: 600,
  run: async ({ digestId }: { digestId: string }, { ctx }) => {
    const result = await digestSource({ store: workerStore(), callModel }, digestId, ctx.attempt.number);
    if (result === "retry") throw new Error("digest will retry");
    return { result };
  },
});
